import * as vscode from 'vscode';
import { createDiagnosticsProvider } from './diagnostics';
import { createCompletionProvider } from './completion';
import { createHoverProvider } from './hover';
import { createQuickFixProvider } from './quickfix';
import { createSemanticTokensProvider } from './highlight';
import { createTreeProvider } from './tree';
import { createPropertiesProvider } from './properties';
import { createDeleteProvider } from './delete';
import { SCRIPT_APPLY_COMMAND, SCRIPT_DISCARD_COMMAND, SCRIPT_SCHEME } from './scriptEditor';

/** Виртуальная вкладка скрипта шага препроцессинга (не шаблон Zabbix). */
const isScript = (doc: { uri: { scheme: string } }): boolean => doc.uri.scheme === SCRIPT_SCHEME;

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
    vscode.workspace.onDidOpenTextDocument((doc) => !isScript(doc) && provider.handleOpen(doc)),
    vscode.workspace.onDidChangeTextDocument(
      (e) => !isScript(e.document) && provider.handleChange(e.document),
    ),
    vscode.workspace.onDidCloseTextDocument((doc) => !isScript(doc) && provider.handleClose(doc)),
  );
  for (const doc of vscode.workspace.textDocuments) {
    provider.handleOpen(doc);
  }

  context.subscriptions.push(
    createCompletionProvider(vscode, extensionPath),
    createHoverProvider(vscode, extensionPath),
    createQuickFixProvider(vscode, extensionPath),
    createSemanticTokensProvider(vscode),
  );

  const tree = createTreeProvider(vscode, extensionPath);
  const properties = createPropertiesProvider(vscode, extensionPath);
  const deleter = createDeleteProvider(vscode, extensionPath);

  context.subscriptions.push(
    vscode.workspace.onDidOpenTextDocument((doc) => !isScript(doc) && deleter.handleOpen(doc)),
    vscode.workspace.onDidChangeTextDocument(
      (e) => !isScript(e.document) && deleter.handleChange(e.document),
    ),
    vscode.workspace.onDidCloseTextDocument((doc) => !isScript(doc) && deleter.handleClose(doc)),
    vscode.commands.registerCommand('zabbix-template-workbench.delete', async (arg?: unknown) => {
      if (typeof arg === 'string') {
        await deleter.deleteNode(arg);
        return;
      }
      if (
        arg !== null &&
        typeof arg === 'object' &&
        typeof (arg as { id?: unknown }).id === 'string'
      ) {
        await deleter.deleteNode((arg as { id: string }).id);
        return;
      }
      await deleter.deleteAtCursor();
    }),
  );
  for (const doc of vscode.workspace.textDocuments) {
    deleter.handleOpen(doc);
  }

  context.subscriptions.push(
    { dispose: () => tree.dispose() },
    { dispose: () => properties.dispose() },
    vscode.workspace.onDidOpenTextDocument((doc) => {
      if (isScript(doc)) return;
      tree.handleOpen(doc);
      properties.handleOpen(doc);
    }),
    vscode.workspace.onDidChangeTextDocument((e) => {
      // Вкладка скрипта шага – не шаблон: ей занимается только редактор скриптов.
      if (isScript(e.document)) {
        properties.scriptEditor.handleChange(e.document);
        return;
      }
      tree.handleChange(e.document);
      properties.handleChange(e.document);
    }),
    vscode.workspace.onDidCloseTextDocument((doc) => {
      if (isScript(doc)) {
        properties.scriptEditor.handleClose(doc);
        return;
      }
      tree.handleClose(doc);
      properties.handleClose(doc);
    }),
    vscode.commands.registerCommand('zabbix-template-workbench.revealInEditor', (id: string) => {
      tree.revealToText(id);
    }),
    vscode.commands.registerCommand('zabbix-template-workbench.goToText', (node: { id: string }) => {
      tree.revealToText(node.id);
    }),
    vscode.commands.registerCommand('zabbix-template-workbench.tree.refresh', () => tree.refresh()),
    vscode.commands.registerCommand('zabbix-template-workbench.apply', () => properties.apply()),
    vscode.commands.registerCommand('zabbix-template-workbench.suggest', () =>
      properties.showSuggestions(),
    ),
    vscode.commands.registerCommand('zabbix-template-workbench.revert', () => properties.revert()),
    vscode.commands.registerCommand(SCRIPT_APPLY_COMMAND, (target?: unknown) =>
      properties.scriptEditor.apply(target),
    ),
    vscode.commands.registerCommand(SCRIPT_DISCARD_COMMAND, (target?: unknown) =>
      properties.scriptEditor.discard(target),
    ),
  );

  // Закрытие вкладки редактора кода возвращает фокус в шаблон: если курсор там
  // не двигался, выбранный в форме объект остаётся прежним.
  const offsets = new Map<string, number>();
  let fromScript = false;
  const cursorMoved = (document: import('vscode').TextDocument, offset: number): boolean => {
    if (document.uri.scheme === SCRIPT_SCHEME) {
      fromScript = true;
      return false;
    }
    const key = document.uri.toString();
    if (properties.isFieldCursor(document, offset)) {
      offsets.set(key, offset);
      return false;
    }
    if (fromScript && offsets.get(key) === offset) return false;
    fromScript = false;
    offsets.set(key, offset);
    return true;
  };

  const syncEditor = (editor: import('vscode').TextEditor | undefined): void => {
      if (editor) {
        tree.handleActiveEditor(editor.document);
        properties.handleOpen(editor.document);
      }
      if (editor && editor.selection) {
        const offset = editor.document.offsetAt(editor.selection.active);
        if (!cursorMoved(editor.document, offset)) return;
        properties.handleCursor(editor.document, offset);
        tree.revealFromCursor(editor.document, offset);
      }
    };

  // Выделение узла в дереве → форма; курсор в тексте → узел.
  tree.onDidSelect((nodeId) => properties.handleTreeSelection(nodeId));
  context.subscriptions.push(
    vscode.window.onDidChangeActiveTextEditor(syncEditor),
    vscode.window.onDidChangeTextEditorSelection((e) => {
      if (e.selections.length > 0) {
        const offset = e.textEditor.document.offsetAt(e.selections[0].active);
        if (!cursorMoved(e.textEditor.document, offset)) return;
        properties.handleCursor(e.textEditor.document, offset);
        tree.revealFromCursor(e.textEditor.document, offset);
      }
    }),
  );

  for (const doc of vscode.workspace.textDocuments) {
    tree.handleOpen(doc);
    properties.handleOpen(doc);
  }
  // Шаблон уже открыт при запуске: синхронизируем дерево и свойства сразу.
  syncEditor(vscode.window.activeTextEditor ?? vscode.window.visibleTextEditors?.[0]);
}

export function deactivate(): void {
  // nothing to dispose yet
}
