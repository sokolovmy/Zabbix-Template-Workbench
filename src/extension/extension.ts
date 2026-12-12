import * as vscode from 'vscode';
import { createDiagnosticsProvider } from './diagnostics';
import { createCompletionProvider } from './completion';
import { createHoverProvider } from './hover';
import { createQuickFixProvider } from './quickfix';
import { createTreeProvider } from './tree';

export function activate(context: vscode.ExtensionContext): void {
  context.subscriptions.push(
    vscode.commands.registerCommand('zabbix-template-workbench.hello', () => {
      vscode.window.showInformationMessage('Zabbix Template Workbench is active.');
    }),
  );

  const extensionPath = context.extensionUri.fsPath;

  const provider = createDiagnosticsProvider(vscode, extensionPath);
  context.subscriptions.push(
    { dispose: () => provider.dispose() },
    vscode.workspace.onDidOpenTextDocument((doc) => provider.handleOpen(doc)),
    vscode.workspace.onDidChangeTextDocument((e) => provider.handleChange(e.document)),
    vscode.workspace.onDidCloseTextDocument((doc) => provider.handleClose(doc)),
  );
  for (const doc of vscode.workspace.textDocuments) {
    provider.handleOpen(doc);
  }

  context.subscriptions.push(
    createCompletionProvider(vscode, extensionPath),
    createHoverProvider(vscode, extensionPath),
    createQuickFixProvider(vscode, extensionPath),
  );

  const tree = createTreeProvider(vscode, extensionPath);
  context.subscriptions.push(
    { dispose: () => tree.dispose() },
    vscode.workspace.onDidOpenTextDocument((doc) => tree.handleOpen(doc)),
    vscode.workspace.onDidChangeTextDocument((e) => tree.handleChange(e.document)),
    vscode.workspace.onDidCloseTextDocument((doc) => tree.handleClose(doc)),
    vscode.commands.registerCommand('zabbix-template-workbench.revealInEditor', (id: string) =>
      tree.revealToText(id),
    ),
    vscode.commands.registerCommand('zabbix-template-workbench.tree.refresh', () => tree.refresh()),
  );
  for (const doc of vscode.workspace.textDocuments) {
    tree.handleOpen(doc);
  }
}

export function deactivate(): void {
  // nothing to dispose yet
}
