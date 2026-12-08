import { stub } from './vscode-stub';
import * as assert from 'assert';
import { MeadowConfigurationProvider } from '../src/typescript/meadow-configuration';
import { MeadowProjectManager, MeadowStartupInfo } from '../src/typescript/meadow-project-manager';

describe('Meadow debug configuration', () => {
	let startup: MeadowStartupInfo;
	let buildConfiguration: string;

	beforeEach(() => {
		stub.errors = [];
		buildConfiguration = 'Debug';
		startup = new MeadowStartupInfo();
		startup.Project = { Path: 'C:\\apps\\Demo\\Demo.csproj' } as any;
		startup.Device = { name: 'Meadow', serial: 'COM4' } as any;
		MeadowProjectManager.Shared = {
			HasSupportedProjects: true,
			StartupInfo: startup,
			selectStartupProject: async () => undefined,
			showDevicePicker: async () => undefined,
		} as any;
	});

	function resolve(config: any = {}): Promise<any> {
		const context = { workspaceState: { get: () => buildConfiguration, update: () => undefined } } as any;
		return new MeadowConfigurationProvider(context).resolveDebugConfiguration(undefined, config);
	}

	it('gives the adapter the project, device and property file', async () => {
		const config = await resolve();

		assert.strictEqual(config.projectPath, 'C:\\apps\\Demo\\Demo.csproj');
		assert.strictEqual(config.projectConfiguration, 'Debug');
		assert.strictEqual(config.serial, 'COM4');
		assert.strictEqual(config.debugPort, startup.DebugPort);
		assert.strictEqual(config.preLaunchTask, 'meadow: Build');
		assert.ok(config.msbuildPropertyFile);
	});

	it('sets no debug port for a Release build', async () => {
		buildConfiguration = 'Release';

		assert.strictEqual((await resolve()).debugPort, undefined);
	});

	it('keeps what the user wrote', async () => {
		const config = await resolve({ projectPath: 'other.csproj', deviceInfo: { serial: 'COM9' } });

		assert.strictEqual(config.projectPath, 'other.csproj');
		assert.strictEqual(config.serial, 'COM9');
	});

	it('stops with a message when no device is attached', async () => {
		startup.Device = undefined;

		assert.strictEqual(await resolve(), undefined);
		assert.deepStrictEqual(stub.errors, ['Device not selected or attached!']);
	});
});
