import './vscode-stub';
import * as assert from 'assert';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { MeadowProjectManager, MSBuildProjectInfo } from '../src/typescript/meadow-project-manager';

describe('Meadow project detection', () => {
	let directory: string;

	beforeEach(() => directory = fs.mkdtempSync(path.join(os.tmpdir(), 'meadow-test-')));
	afterEach(() => fs.rmSync(directory, { recursive: true, force: true }));

	async function read(xml: string): Promise<MSBuildProjectInfo> {
		const file = path.join(directory, 'ProjectLab_Demo.csproj');
		fs.writeFileSync(file, xml);
		return MSBuildProjectInfo.fromProject({ fsPath: file } as any);
	}

	for (const framework of ['netstandard2.1', 'net10.0']) {
		it(`accepts a Meadow.Sdk project targeting ${framework}`, async () => {
			const info = await read(`<Project Sdk="Meadow.Sdk/1.1.0"><PropertyGroup><TargetFramework>${framework}</TargetFramework></PropertyGroup></Project>`);

			assert.strictEqual(info.Name, 'ProjectLab_Demo');
			assert.ok(MeadowProjectManager.getIsSupportedProject(info));
		});
	}

	it('accepts a project that references Meadow.Foundation', async () => {
		const info = await read('<Project Sdk="Microsoft.NET.Sdk"><ItemGroup><PackageReference Include="Meadow.Foundation" /></ItemGroup></Project>');

		assert.ok(MeadowProjectManager.getIsSupportedProject(info));
	});

	it('ignores other projects', async () => {
		const info = await read('<Project Sdk="Microsoft.NET.Sdk"><ItemGroup><PackageReference Include="Newtonsoft.Json" /></ItemGroup></Project>');

		assert.ok(!MeadowProjectManager.getIsSupportedProject(info));
	});
});
