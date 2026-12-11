import * as vscode from 'vscode';

export function activate(context: vscode.ExtensionContext): void {
  context.subscriptions.push(
    vscode.commands.registerCommand('zabbix-template-workbench.hello', () => {
      vscode.window.showInformationMessage('Zabbix Template Workbench is active.');
    }),
  );
}

export function deactivate(): void {
  // nothing to dispose yet
}
