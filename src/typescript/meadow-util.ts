import { randomUUID } from 'crypto'
import * as SerialPort  from 'serialport';
import * as Fs from 'fs';
import * as os from 'os';

interface CommandResponse<T> {
	id: string;
	command: string;
	error?: string;
	response?: T;
}

export interface SimpleResult {
	sucess: boolean;
}

export class DeviceData {
	name: string;
	serial: string;
	platform: string;
	version: string;
}

const path = require('path');
const execa = require('execa');

import * as vscode from 'vscode';

export class MeadowUtil
{
	public UtilPath: string;

	isUnix: boolean = true;

	constructor()
	{
		var thisExtension = vscode.extensions.getExtension('wildernesslabs.meadow');

		var os = require('os');

		var plat = os.platform();

		if (plat.indexOf('win32') >= 0)
			this.isUnix = false;

		var extPath = thisExtension.extensionPath;

		// NODE_ENV only says which build the extension was bundled as, not which host build is installed, so
		// prefer the matching one and fall back to the other instead of pointing at a file that is not there
		const isProduction = process.env.NODE_ENV === "production";
		const order = isProduction ? ["Release", "Debug"] : ["Debug", "Release"];
		const candidates = order.map(c => path.join(extPath, 'src', 'csharp', 'bin', c, 'net8.0', 'meadow-debugging.dll'));

		this.UtilPath = candidates.find(p => Fs.existsSync(p)) ?? candidates[0];
	}

	async RunCommand<TResult>(cmd: string, args: string[] = null, timeoutMs: number = 20000)
	{
		var stdargs = [`util`, `-c=${cmd}`];

		if (args && args.length > 0)
		{
			for (const a of args)
				stdargs.push(a);
		}

		var proc: any;

		try {
			proc = await execa('dotnet', [ this.UtilPath ].concat(stdargs), { timeout: timeoutMs });
		} catch (e) {
			// execa errors carry a short readable message (exit code, timeout, command not found)
			throw new Error(`The Meadow helper '${cmd}' failed: ${e.shortMessage ?? e.message}`);
		}

		var txt = (proc['stdout'] ?? '').trim();

		if (!txt) {
			throw new Error(`The Meadow helper '${cmd}' returned no output${proc['stderr'] ? ': ' + proc['stderr'] : ''}`);
		}

		var parsed: CommandResponse<TResult>;
		try {
			parsed = JSON.parse(txt) as CommandResponse<TResult>;
		} catch (e) {
			throw new Error(`The Meadow helper '${cmd}' returned something unreadable: ${txt.substring(0, 200)}`);
		}

		if (parsed.error) {
			throw new Error(`The Meadow helper '${cmd}' reported: ${parsed.error}`);
		}

		return parsed;
	}

	public async GetDevices()
	{
		var r = await this.RunCommand<Array<DeviceData>>("devices");
		return r.response;
	}

	

	// SerialPort doesn't work on M1 Apple Silicon yet :(
	// public async GetDevices()
	// {
	// 	var ports = await SerialPort.list();

	// 	return ports.map(p => ({
	// 		name: p.productId ?? p.manufacturer ?? p.serialNumber,
	// 		serial: p.serialNumber
	// 	})) as DeviceData[];
	// }
}

export function getTempFile(): string {
	var tempFileName = 'vscode-meadow-' + randomUUID() + '.txt'
	const tempFile = path.join(os.tmpdir(), tempFileName)
	return tempFile
}