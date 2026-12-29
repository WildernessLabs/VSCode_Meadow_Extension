import * as assert from 'assert';
import { MsBuildProjectAnalyzer } from '../src/typescript/msbuild-project-analyzer';

const project = `<Project Sdk="Meadow.Sdk/1.1.0">
  <PropertyGroup>
    <TargetFramework>net10.0</TargetFramework>
    <AssemblyName>App</AssemblyName>
  </PropertyGroup>
  <PropertyGroup Condition="'$(Configuration)' == 'Release'">
    <Optimize>true</Optimize>
  </PropertyGroup>
  <ItemGroup>
    <PackageReference Include="Meadow.Foundation" Version="1.0.0" />
    <ProjectReference Include="..\\Library\\Library.csproj" />
  </ItemGroup>
</Project>`;

describe('MsBuildProjectAnalyzer', () => {
	let analyzer: MsBuildProjectAnalyzer;

	before(async () => {
		analyzer = new MsBuildProjectAnalyzer(project);
		await analyzer.analyze();
	});

	it('reads the SDK and assembly name', () => {
		assert.strictEqual(analyzer.getSdk(), 'Meadow.Sdk/1.1.0');
		assert.strictEqual(analyzer.getProjectName(), 'App');
	});

	it('lists package and project references', () => {
		assert.deepStrictEqual(analyzer.getPackageReferences(), ['Meadow.Foundation']);
		assert.deepStrictEqual(analyzer.getProjectReferences(), ['..\\Library\\Library.csproj']);
	});

	it('finds the configurations named in conditions', () => {
		assert.deepStrictEqual(analyzer.getConfigurationNames(), ['Release']);
	});

	it('applies a conditional property group only for its configuration', () => {
		assert.ok('optimize' in analyzer.getProperties('Release', 'AnyCPU'));
		assert.ok(!('optimize' in analyzer.getProperties('Debug', 'AnyCPU')));
	});

	it('rejects XML that cannot be parsed', async () => {
		await assert.rejects(new MsBuildProjectAnalyzer('<Project').analyze());
	});
});
