/**
 * H1: VS Code DocumentSemanticTokensProvider для Zabbix-шаблонов (карточка H1).
 * Ядро – `src/core/highlight/` (обход AST, карта экранирования, лексеры);
 * здесь только легенда и delta-кодирование. Форматы yaml/xml/json – через
 * `parseDocument` и карту экранирования по формату (X2b). Кэша нет: пересчёт
 * на вызов (корпус 22k строк – ~65 мс), иначе риск устаревших токенов при
 * reopen документа.
 */
import type { HighlightTokenType } from '../../docs/contracts/highlight';
import { collectSemanticTokens, encodeSemanticTokens } from '../core/highlight';
import { parseDocument, DOCUMENT_SELECTOR } from '../core/document';

/** Порядок типов – индекс в `SemanticTokens.data`; стандартные типы LSP. */
const TOKEN_TYPES: readonly HighlightTokenType[] = [
  'string',
  'number',
  'keyword',
  'operator',
  'comment',
  'function',
  'variable',
  'property',
  'macro',
  'regexp',
];

export function createSemanticTokensProvider(
  vscode: typeof import('vscode'),
): import('vscode').Disposable {
  const legend = new vscode.SemanticTokensLegend(TOKEN_TYPES as string[], []);

  const provider: import('vscode').DocumentSemanticTokensProvider = {
    provideDocumentSemanticTokens(
      document: import('vscode').TextDocument,
      _token: import('vscode').CancellationToken,
    ): import('vscode').SemanticTokens | undefined {
      const text = document.getText();
      const info = parseDocument(text, document.languageId);
      if (info.version === null) return undefined;
      const tokens = collectSemanticTokens(text, info.version, info.format);
      const data = encodeSemanticTokens(text, tokens, TOKEN_TYPES);
      return new vscode.SemanticTokens(data);
    },
  };

  const selector: import('vscode').DocumentSelector = DOCUMENT_SELECTOR;
  return vscode.languages.registerDocumentSemanticTokensProvider(selector, provider, legend);
}
