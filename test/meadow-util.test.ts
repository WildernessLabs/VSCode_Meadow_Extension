import { stub } from './vscode-stub';
import * as assert from 'assert';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { getTempFile, MeadowUtil } from '../src/typescript/meadow-util';

describe('Meadow helper', () => {
	beforeEach(() => stub.extensionPath = fs.mkdtempSync(path.join(os.tmpdir(), 'meadow-test-')));
	afterEach(() => fs.rmSync(stub.extensionPath, { recursive: true, force: true }));

	function addAdapter(configuration: string): string {
		const directory = path.join(stub.extensionPath, 'src', 'csharp', 'bin', configuration, 'net8.0');
		fs.mkdirSync(directory, { recursive: true });
		const file = path.join(directory, 'meadow-debugging.dll');
		fs.writeFileSync(file, '');
		return file;
	}

	// A released package holds only the Release build of the adapter
	for (const configuration of ['Release', 'Debug']) {
		it(`finds the adapter when only the ${configuration} build is installed`, () => {
			const adapter = addAdapter(configuration);

			assert.strictEqual(new MeadowUtil().UtilPath, adapter);
		});
	}

	it('names a different property file each time', () => {
		const first = getTempFile();

		assert.strictEqual(path.dirname(first), path.normalize(os.tmpdir()));
		assert.notStrictEqual(first, getTempFile());
	});
});
