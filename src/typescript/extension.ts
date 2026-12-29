/*---------------------------------------------------------
 * Copyright (C) Microsoft Corporation. All rights reserved.
 *--------------------------------------------------------*/

'use strict';

import * as vscode from 'vscode';
import * as fs from 'fs';
import * as path from 'path';
import { MeadowProjectManager } from "./meadow-project-manager";
import { MeadowConfigurationProvider } from "./meadow-configuration";
import { MeadowBuildTaskProvider } from './meadow-build-task';
import { MeadowUtil } from './meadow-util';
import { DebugProtocol } from '@vscode/debugprotocol';
import * as nls from 'vscode-nls';

const localize = nls.config({ locale: process.env.VSCODE_NLS_CONFIG })();

const meadowConfiguration = vscode.workspace.getConfiguration('meadow');

var currentDebugSession: vscode.DebugSession;
export const isWindows = process.platform == "win32";
export const isMacOS = process.platform == "darwin";
export const isLinux = process.platform == "linux";

// A small timeline of what the extension saw and did, written next to the adapter log, so a problem with
// the Debug Console not coming to the front can be read from a tester's files.
let timelineFile: string | undefined;
function timeline(message: string) {
	if (!timelineFile)
		return;
	try {
		fs.appendFileSync(timelineFile, `${new Date().toISOString()} ${message}
`);
	} catch { /* logging must never break a session */ }
}

export function activate(context: vscode.ExtensionContext) {
	try {
		fs.mkdirSync(context.logUri.fsPath, { recursive: true });
		timelineFile = path.join(context.logUri.fsPath, 'meadow-extension-timeline.log');
		timeline('extension activated');
	} catch { /* no timeline then */ }

	this.MeadowProjectManager = new MeadowProjectManager(context);

	this.meadowBuildTaskProvider = vscode.tasks.registerTaskProvider(MeadowBuildTaskProvider.MeadowBuildScriptType, new MeadowBuildTaskProvider(context));
	
	//context.subscriptions.push(vscode.commands.registerCommand('extension.meadow.configureExceptions', () => configureExceptions()));
	context.subscriptions.push(vscode.commands.registerCommand(
		'extension.meadow.startSession',
		config => startSession(config)));

	// Start the adapter with a log file of its own: VS Code throws away the adapter's stderr, so without this
	// there is nothing to look at when a session misbehaves.
	context.subscriptions.push(vscode.debug.registerDebugAdapterDescriptorFactory('meadow', new MeadowDebugAdapterFactory(context)));

	context.subscriptions.push(vscode.debug.registerDebugAdapterTrackerFactory('meadow', new MeadowDebugAdapterTrackerFactory(context)));

	const provider = new MeadowConfigurationProvider(context);
	context.subscriptions.push(vscode.debug.registerDebugConfigurationProvider('meadow', provider, vscode.DebugConfigurationProviderTriggerKind.Initial | vscode.DebugConfigurationProviderTriggerKind.Dynamic));

	context.subscriptions.push(vscode.debug.onDidStartDebugSession(async (s) => {
		let type = s.type;

		if (type === "vslsShare") {
			const debugSessionInfo = await s.customRequest("debugSessionInfo");
			type = debugSessionInfo.configurationProperties.type;
		}

		if (type === "meadow") {
			currentDebugSession = s;
			timeline('session started');
			// Focus the Debug Console when debugging starts
			// VS Code can reveal another panel (the build task's terminal) after the session starts, so ask again a few
			// times and stop as soon as the session has ended.
			for (const delay of [0, 500, 1500, 3000]) {
				setTimeout(() => {
					if (currentDebugSession === s) {
						timeline(`focusing the Debug Console (after ${delay} ms)`);
						vscode.commands.executeCommand('workbench.debug.action.focusRepl');
					}
				}, delay);
			}
		}
	}));

	context.subscriptions.push(vscode.debug.onDidTerminateDebugSession((s) => {
		if (s.type === "meadow") {
			// the next build must not reuse this session's debug info, and its property file is no longer needed
			context.workspaceState.update('currentDebugConfiguration', undefined);

			const propertyFile = s.configuration?.msbuildPropertyFile;
			if (typeof propertyFile === "string" && path.basename(propertyFile).startsWith("vscode-meadow-")) {
				fs.unlink(propertyFile, () => { /* already gone is fine */ });
			}
		}

		if (s === currentDebugSession) {
			currentDebugSession = null;
			// this.reloadStatus.hide();
			// this.debugMetrics.hide();
			const debugSessionEnd = new Date();
			// this.disableAllServiceExtensions();
		}
	}));
}

const MAX_ADAPTER_LOGS = 10;

/**
 * Tells the user when the adapter process dies on its own. Without this VS Code just ends the session,
 * and the reason is only in a log file the user does not know about.
 */
class MeadowDebugAdapterTrackerFactory implements vscode.DebugAdapterTrackerFactory {
	constructor(private context: vscode.ExtensionContext) {
	}

	createDebugAdapterTracker(session: vscode.DebugSession): vscode.ProviderResult<vscode.DebugAdapterTracker> {
		let disconnectRequested = false;
		const seenEvents = new Set<string>();

		const report = async (reason: string) => {
			const open = 'Open Log Folder';
			const choice = await vscode.window.showErrorMessage(`The Meadow debug adapter stopped unexpectedly (${reason}). Debugging has ended; the device may need a moment to recover before the next session.`, open);
			if (choice === open) {
				vscode.commands.executeCommand('revealFileInOS', vscode.Uri.file(this.context.logUri.fsPath));
			}
		};

		return {
			onWillReceiveMessage: (message: any) => {
				if (message?.command === 'disconnect')
					disconnectRequested = true;
				if (message?.type === 'request' && ['initialize', 'launch', 'configurationDone', 'disconnect'].includes(message.command))
					timeline(`request ${message.command}`);

				// VS Code only reports the session as started once the launch request is answered, and the adapter
				// answers it when the deploy is finished (minutes when files changed). Bring the Debug Console up now.
				if (message?.type === 'request' && message.command === 'launch') {
					for (const delay of [0, 500, 1500]) {
						setTimeout(() => {
							if (!disconnectRequested) {
								timeline(`focusing the Debug Console from the launch request (after ${delay} ms)`);
								vscode.commands.executeCommand('workbench.debug.action.focusRepl');
							}
						}, delay);
					}
				}
			},
			onDidSendMessage: (message: any) => {
				if (message?.type === 'response' && ['initialize', 'launch', 'configurationDone'].includes(message.command))
					timeline(`response ${message.command} success=${message.success}`);
				else if (message?.type === 'event' && !seenEvents.has(message.event) && ['initialized', 'progressStart', 'progressEnd', 'output', 'stopped'].includes(message.event)) {
					seenEvents.add(message.event);
					timeline(`first event ${message.event}`);
				}
			},
			onError: (error: Error) => {
				if (!disconnectRequested)
					report(error?.message ?? 'communication error');
			},
			onExit: (code: number | undefined, signal: string | undefined) => {
				if (disconnectRequested)
					return; // a normal stop: VS Code ends the adapter right after the disconnect reply

				if ((code !== undefined && code !== 0) || signal)
					report(signal ? `signal ${signal}` : `exit code ${code}`);
			}
		};
	}
}

class MeadowDebugAdapterFactory implements vscode.DebugAdapterDescriptorFactory {
	constructor(private context: vscode.ExtensionContext) {
	}

	createDebugAdapterDescriptor(session: vscode.DebugSession): vscode.ProviderResult<vscode.DebugAdapterDescriptor> {
		try {
			const hostPath = new MeadowUtil().UtilPath;

			if (!fs.existsSync(hostPath)) {
				// let VS Code fall back to the program declared in package.json
				return undefined;
			}

			const args = [hostPath, '--trace'];

			const logFile = this.createLogFile();
			if (logFile) {
				args.push(`--log-file=${logFile}`);
			}

			return new vscode.DebugAdapterExecutable('dotnet', args);
		} catch (e) {
			console.error(`Unable to prepare the Meadow debug adapter log: ${e}`);
			return undefined;
		}
	}

	private createLogFile(): string | undefined {
		try {
			const folder = this.context.logUri.fsPath;
			fs.mkdirSync(folder, { recursive: true });

			// keep the newest logs only
			const old = fs.readdirSync(folder)
				.filter(f => f.startsWith('meadow-adapter-') && f.endsWith('.log'))
				.sort();
			for (const f of old.slice(0, Math.max(0, old.length - (MAX_ADAPTER_LOGS - 1)))) {
				try { fs.unlinkSync(path.join(folder, f)); } catch { /* in use or already gone */ }
			}

			const stamp = new Date().toISOString().replace(/[:.]/g, '-');
			return path.join(folder, `meadow-adapter-${stamp}.log`);
		} catch (e) {
			console.error(`Unable to create the Meadow adapter log file: ${e}`);
			return undefined;
		}
	}
}

export function deactivate() {
	MeadowProjectManager.resetLaunchConfigurations();
}

//----- configureExceptions ---------------------------------------------------------------------------------------------------

// we store the exception configuration in the workspace or user settings as
type ExceptionConfigurations = { [exception: string]: DebugProtocol.ExceptionBreakMode; };

// if the user has not configured anything, we populate the exception configurationwith these defaults
const DEFAULT_EXCEPTIONS: ExceptionConfigurations = {
	"System.Exception": "never",
	"System.SystemException": "never",
	"System.ArithmeticException": "never",
	"System.ArrayTypeMismatchException": "never",
	"System.DivideByZeroException": "never",
	"System.IndexOutOfRangeException": "never",
	"System.InvalidCastException": "never",
	"System.NullReferenceException": "never",
	"System.OutOfMemoryException": "never",
	"System.OverflowException": "never",
	"System.StackOverflowException": "never",
	"System.TypeInitializationException": "never"
};

class BreakOptionItem implements vscode.QuickPickItem {
	label: string;
	description: string;
	breakMode: DebugProtocol.ExceptionBreakMode
}

// the possible exception options converted into QuickPickItem
const OPTIONS = ['never', 'always', 'unhandled'].map<BreakOptionItem>((bm: DebugProtocol.ExceptionBreakMode) => {
	return {
		label: translate(bm),
		description: '',
		breakMode: bm
	}
});

class ExceptionItem implements vscode.QuickPickItem {
	label: string;
	description: string;
	model: DebugProtocol.ExceptionOptions
}

function translate(mode: DebugProtocol.ExceptionBreakMode): string {
	switch (mode) {
		case 'never':
			return localize('breakmode.never', "Never break");
		case 'always':
			return localize('breakmode.always', "Always break");
		case 'unhandled':
			return localize('breakmode.unhandled', "Break when unhandled");
		default:
			return mode;
	}
}

function getModel(): ExceptionConfigurations {

	let model = DEFAULT_EXCEPTIONS;
	if (meadowConfiguration) {
		const exceptionOptions = meadowConfiguration.get('exceptionOptions');
		if (exceptionOptions) {
			model = <ExceptionConfigurations>exceptionOptions;
		}
	}
	return model;
}

/*function configureExceptions(): void {

	const options: vscode.QuickPickOptions = {
		placeHolder: localize('select.exception', "First Select Exception"),
		matchOnDescription: true,
		matchOnDetail: true
	};

	const exceptionItems: vscode.QuickPickItem[] = [];
	const model = getModel();
	for (var exception in model) {
		exceptionItems.push({
			label: exception,
			description: model[exception] !== 'never' ? "⚡ ${translate(model[exception])}" : ''
		});
	}

	vscode.window.showQuickPick(exceptionItems, options).then(exceptionItem => {

		if (exceptionItem) {

			const options: vscode.QuickPickOptions = {
				placeHolder: localize('select.break.option', "Then Select Break Option"),
				matchOnDescription: true,
				matchOnDetail: true
			};

			vscode.window.showQuickPick(OPTIONS, options).then(item => {
				if (item) {
					model[exceptionItem.label] = item.breakMode;
					if (meadowConfiguration) {
						meadowConfiguration.update('exceptionOptions', model);
					}
					setExceptionBreakpoints(model);
				}
			});
		}
	});
}*/

function setExceptionBreakpoints(model: ExceptionConfigurations): Thenable<DebugProtocol.SetExceptionBreakpointsResponse> {

	const args: DebugProtocol.SetExceptionBreakpointsArguments = {
		filters: [],
		exceptionOptions: convertToExceptionOptions(model)
	}

	return vscode.commands.executeCommand<DebugProtocol.SetExceptionBreakpointsResponse>('workbench.customDebugRequest', 'setExceptionBreakpoints', args);
}

function convertToExceptionOptions(model: ExceptionConfigurations): DebugProtocol.ExceptionOptions[] {

	const exceptionItems: DebugProtocol.ExceptionOptions[] = [];
	for (var exception in model) {
		exceptionItems.push({
			path: [{ names: [exception] }],
			breakMode: model[exception]
		});
	}
	return exceptionItems;
}

//----- configureExceptions ---------------------------------------------------------------------------------------------------

/**
 * The result type of the startSession command.
 */
class StartSessionResult {
	status: 'ok' | 'initialConfiguration' | 'saveConfiguration';
	content?: string;	// launch.json content for 'save'
};

function startSession(config: any): StartSessionResult {

	if (config && !config.__exceptionOptions) {
		config.__exceptionOptions = convertToExceptionOptions(getModel());
	}

	vscode.commands.executeCommand('vscode.startDebug', config);

	return {
		status: 'ok'
	};
}