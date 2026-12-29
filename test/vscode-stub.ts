// The 'vscode' module only exists inside VS Code. This stands in for the parts the code under test touches,
// so the tests run under plain Node.
const Module = require('module');

export const stub: any = {
	extensionPath: '',
	errors: [] as string[],
	window: {
		showErrorMessage: (message: string) => { stub.errors.push(message); },
		showInformationMessage: () => undefined,
	},
	extensions: {
		getExtension: () => ({ extensionPath: stub.extensionPath }),
	},
};

const load = Module._load;
Module._load = function (request: string, ...rest: any[]) {
	return request === 'vscode' ? stub : load.call(this, request, ...rest);
};
