/**
 * VS Code quick fixes provider для Zabbix-шаблонов.
 * Предлагает исправления для диагностик валидатора.
 */
import { schemasDirOf } from '../core/schema/load';
import * as path from 'node:path';
import type { QuickFixResult } from '../contracts/complete';
import { generateQuickFixes } from '../core/complete';
import { parseDocument, DOCUMENT_SELECTOR } from '../core/document';

/**
 * Создание VS Code code actions provider.
 */
export function createQuickFixProvider(
  vscode: typeof import('vscode'),
  extensionPath: string,
): import('vscode').Disposable {
  const schemasDir = schemasDirOf(extensionPath);

  const provider: import('vscode').CodeActionProvider = {
    provideCodeActions(
      document: import('vscode').TextDocument,
      range: import('vscode').Range,
      context: import('vscode').CodeActionContext,
      _token: import('vscode').CancellationToken,
    ): import('vscode').ProviderResult<import('vscode').CodeAction[]> {
      const text = document.getText();
      const info = parseDocument(text, document.languageId);
      if (!info.version) return [];

      const actions: import('vscode').CodeAction[] = [];

      // Обрабатываем диагностики из context
      for (const diag of context.diagnostics) {
        if (diag.source !== 'zabbix') continue;

        const offset = document.offsetAt(range.start);
        const quickFixes = generateQuickFixes(
          {
            code: String(diag.code),
            message: diag.message,
            path: '/',
            tag: null,
          },
          text,
          offset,
          info.format,
        );

        for (const fix of quickFixes) {
          const action = new vscode.CodeAction(fix.label, vscode.CodeActionKind.QuickFix);
          const edit = new vscode.WorkspaceEdit();
          const fixRange = new vscode.Range(
            document.positionAt(fix.range.start),
            document.positionAt(fix.range.end),
          );
          edit.replace(document.uri, fixRange, fix.insertText);
          action.edit = edit;
          action.diagnostics = [diag];
          actions.push(action);
        }
      }

      return actions;
    },
  };

  const selector = DOCUMENT_SELECTOR;
  return vscode.languages.registerCodeActionsProvider(selector, provider, {
    providedCodeActionKinds: [vscode.CodeActionKind.QuickFix],
  });
}
