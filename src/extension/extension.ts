import * as vscode from 'vscode';
import { createDiagnosticsProvider } from './diagnostics';

export function activate(context: vscode.ExtensionContext): void {
  context.subscriptions.push(
    vscode.commands.registerCommand('zabbix-template-workbench.hello', () => {
      vscode.window.showInformationMessage('Zabbix Template Workbench is active.');
    }),
  );

  const provider = createDiagnosticsProvider(vscode, context.extensionUri.fsPath);
  context.subscriptions.push(
    { dispose: () => provider.dispose() },
    vscode.workspace.onDidOpenTextDocument((doc) => provider.handleOpen(doc)),
    vscode.workspace.onDidChangeTextDocument((e) => provider.handleChange(e.document)),
    vscode.workspace.onDidCloseTextDocument((doc) => provider.handleClose(doc)),
  );
  for (const doc of vscode.workspace.textDocuments) {
    provider.handleOpen(doc);
  }
}

export function deactivate(): void {
  // nothing to dispose yet
}
