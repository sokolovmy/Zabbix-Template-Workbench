import * as vscode from 'vscode';
import { createDiagnosticsProvider } from './diagnostics';
import { createCompletionProvider } from './completion';
import { createHoverProvider } from './hover';
import { createQuickFixProvider } from './quickfix';
import { createTreeProvider } from './tree';
import { createPropertiesProvider } from './properties';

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
  const properties = createPropertiesProvider(vscode, extensionPath);

  context.subscriptions.push(
    { dispose: () => tree.dispose() },
    { dispose: () => properties.dispose() },
    vscode.workspace.onDidOpenTextDocument((doc) => {
      tree.handleOpen(doc);
      properties.handleOpen(doc);
    }),
    vscode.workspace.onDidChangeTextDocument((e) => {
      tree.handleChange(e.document);
      properties.handleChange(e.document);
    }),
    vscode.workspace.onDidCloseTextDocument((doc) => {
      tree.handleClose(doc);
      properties.handleClose(doc);
    }),
    vscode.commands.registerCommand('zabbix-template-workbench.revealInEditor', (id: string) => {
      tree.revealToText(id);
    }),
    vscode.commands.registerCommand('zabbix-template-workbench.tree.refresh', () => tree.refresh()),
    vscode.commands.registerCommand('zabbix-template-workbench.apply', () => properties.apply()),
    vscode.commands.registerCommand('zabbix-template-workbench.revert', () => properties.revert()),
  );

  // Выделение узла в дереве → форма; курсор в тексте → узел.
  tree.onDidSelect((nodeId) => properties.handleTreeSelection(nodeId));
  context.subscriptions.push(
    vscode.window.onDidChangeActiveTextEditor((editor) => {
      if (editor && editor.selection) {
        properties.handleCursor(editor.document, editor.document.offsetAt(editor.selection.active));
      }
    }),
    vscode.window.onDidChangeTextEditorSelection((e) => {
      if (e.selections.length > 0) {
        const offset = e.textEditor.document.offsetAt(e.selections[0].active);
        properties.handleCursor(e.textEditor.document, offset);
      }
    }),
  );

  for (const doc of vscode.workspace.textDocuments) {
    tree.handleOpen(doc);
    properties.handleOpen(doc);
  }
}

export function deactivate(): void {
  // nothing to dispose yet
}
