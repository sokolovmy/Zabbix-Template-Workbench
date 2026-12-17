/**
 * VS Code completion provider для Zabbix-шаблонов (карточка E2).
 * Использует ядро `src/core/complete/` и схемы из `schemas/`.
 */
import * as fs from 'node:fs';
import * as path from 'node:path';
import type {
  CompletionContext,
  CompletionItem as ContractCompletionItem,
} from '../../docs/contracts/complete';
import { completeAt } from '../core/complete';
import { parseDocument, DOCUMENT_SELECTOR } from '../core/document';
import { valueFromAst } from '../core/rules/ast';
import { detectVersion, isZabbixExport } from './diagnostics';
import { XML } from '../../docs/contracts/diagnostics';
import type { Rule, ValueMapNode } from '../../docs/contracts/diagnostics';

const schemaCache = new Map<string, Rule>();

function loadSchema(version: string, schemasDir: string): Rule {
  const cached = schemaCache.get(version);
  if (cached) return cached;
  const file = path.join(schemasDir, `${version}.json`);
  const schema = JSON.parse(fs.readFileSync(file, 'utf8')) as Rule;
  schemaCache.set(version, schema);
  return schema;
}

function rootRule(version: string, schemasDir: string): Rule {
  const schema = loadSchema(version, schemasDir);
  return {
    type: XML.ARRAY,
    rules: { zabbix_export: { ...schema, type: schema.type | XML.REQUIRED } },
  };
}

/**
 * Определение контекста дополнения по позиции в тексте.
 */
function getCompletionContext(
  text: string,
  position: number,
  version: string,
  schemasDir: string,
): CompletionContext | null {
  const { document } = parseDocument(text);
  const value = valueFromAst(document);

  // Навигация по схеме и данным
  const root = rootRule(version, schemasDir);
  const zabbixExportRule = (root.rules as Record<string, Rule>).zabbix_export;
  const zabbixExportData = value.kind === 'map' ? value.entries.get('zabbix_export') : null;
  if (!zabbixExportRule || !zabbixExportData || zabbixExportData.kind !== 'map') {
    return null;
  }

  // Определяем, в каком мы mapping'е
  const lineStart = findLineStart(text, position);
  const line = text.slice(lineStart, position);
  const indent = line.length - line.trimStart().length;

  // Для упрощения: если indent === 2 – мы в zabbix_export,
  // если indent > 2 – мы в вложенном mapping'е
  if (indent <= 2) {
    return {
      version,
      rule: zabbixExportRule,
      data: zabbixExportData,
      siblings: (zabbixExportRule.rules ?? {}) as Record<string, Rule>,
      text,
      position,
    };
  }

  // Для вложенных mapping'ов – упрощённая навигация
  // (полная навигация по AST – задача D1)
  return {
    version,
    rule: zabbixExportRule,
    data: zabbixExportData,
    siblings: (zabbixExportRule.rules ?? {}) as Record<string, Rule>,
    text,
    position,
  };
}

function findLineStart(text: string, position: number): number {
  for (let i = position - 1; i >= 0; i--) {
    if (text[i] === '\n') return i + 1;
  }
  return 0;
}

/**
 * Создание VS Code completion provider.
 */
export function createCompletionProvider(
  vscode: typeof import('vscode'),
  extensionPath: string,
): import('vscode').Disposable {
  const schemasDir = path.join(extensionPath, 'schemas');

  const provider: import('vscode').CompletionItemProvider = {
    provideCompletionItems(
      document: import('vscode').TextDocument,
      position: import('vscode').Position,
      _token: import('vscode').CancellationToken,
      _context: import('vscode').CompletionContext,
    ): import('vscode').ProviderResult<import('vscode').CompletionItem[]> {
      const text = document.getText();
      if (!isZabbixExport(text)) return [];

      const version = detectVersion(text);
      if (!version) return [];

      const offset = document.offsetAt(position);
      const ctx = getCompletionContext(text, offset, version, schemasDir);
      if (!ctx) return [];

      const result = completeAt(ctx);
      return result.items.map((item) => toVscodeCompletionItem(item, vscode));
    },
  };

  const selector = DOCUMENT_SELECTOR;
  return vscode.languages.registerCompletionItemProvider(selector, provider);
}

function toVscodeCompletionItem(
  item: ContractCompletionItem,
  vscode: typeof import('vscode'),
): import('vscode').CompletionItem {
  const kind =
    item.kind === 'key'
      ? vscode.CompletionItemKind.Property
      : item.kind === 'constant'
        ? vscode.CompletionItemKind.EnumMember
        : item.kind === 'snippet'
          ? vscode.CompletionItemKind.Snippet
          : vscode.CompletionItemKind.Reference;

  const ci = new vscode.CompletionItem(item.label, kind);
  ci.detail = item.detail;

  if (item.isSnippet) {
    ci.insertText = new vscode.SnippetString(item.insertText);
  } else {
    ci.insertText = item.insertText;
  }

  ci.sortText = String(item.sortPriority).padStart(4, '0');
  return ci;
}
