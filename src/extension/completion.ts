/**
 * VS Code completion provider для Zabbix-шаблонов (карточки E2, X2b).
 * Использует ядро `src/core/complete/` и схемы из `schemas/`; контекст
 * находится по AST (форматы yaml/xml/json), вставки – по формату.
 */
import * as fs from 'node:fs';
import * as path from 'node:path';
import type {
  CompletionContext,
  CompletionItem as ContractCompletionItem,
} from '../../docs/contracts/complete';
import type { AstDocumentNode, AstMappingNode, AstNode } from '../../docs/contracts/ast';
import type { Rule, ValueMapNode, ValueNode } from '../../docs/contracts/diagnostics';
import { completeAt } from '../core/complete';
import { parseDocument, DOCUMENT_SELECTOR } from '../core/document';
import type { DocumentInfo } from '../core/document';
import { valueFromAst } from '../core/rules/ast';
import { XML } from '../../docs/contracts/diagnostics';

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
 * Определение контекста дополнения по позиции в тексте (X2b: контекст по AST,
 * формат – из документа).
 */
export function getCompletionContext(
  text: string,
  position: number,
  version: string,
  schemasDir: string,
  format: DocumentInfo['format'] = 'yaml',
): CompletionContext | null {
  return contextFromInfo(parseDocument(text, format), position, version, schemasDir, text);
}

/** Контекст по уже разобранному документу (provider не парсит дважды). */
export function contextFromInfo(
  info: DocumentInfo,
  position: number,
  version: string,
  schemasDir: string,
  text: string,
): CompletionContext | null {
  const value = valueFromAst(info.document);
  const root = rootRule(version, schemasDir);
  const found = contextFromAst(info.document, value, root, position);
  if (!found) return null;
  return {
    version,
    rule: found.rule,
    data: found.data,
    siblings: found.siblings,
    text,
    position,
    format: info.format,
  };
}

interface SchemaContext {
  rule: Rule;
  data: ValueMapNode;
  siblings: Record<string, Rule>;
}

/**
 * Контекст схемы в позиции: самый вложенный mapping, чей диапазон содержит
 * позицию; путь к нему по родителям – ключи для спуска по схеме.
 */
function contextFromAst(
  document: AstDocumentNode,
  value: ValueNode,
  root: Rule,
  position: number,
): SchemaContext | null {
  const holder: { node: AstMappingNode | null } = { node: null };
  const visit = (node: AstNode): void => {
    if (node.kind === 'mapping') {
      if (position >= node.range.start && position <= node.range.end) {
        const prev = holder.node;
        if (
          prev === null ||
          node.range.end - node.range.start < prev.range.end - prev.range.start
        ) {
          holder.node = node;
        }
      }
      for (const entry of node.entries) visit(entry.value);
    } else if (node.kind === 'sequence') {
      for (const item of node.items) visit(item);
    } else if (node.kind === 'entry') {
      visit(node.value);
    } else if (node.kind === 'document') {
      visit(node.root);
    }
  };
  visit(document);
  const best = holder.node;

  if (value.kind !== 'map') return null;
  let rule: Rule = root;
  let data: ValueNode | undefined = value;
  if (best !== null) {
    const keys: string[] = [];
    let cur: AstNode | null = best;
    while (cur !== null && cur.parent !== null) {
      if (cur.parent.kind === 'entry' && cur.parent.value === cur) {
        keys.push(String(cur.parent.key.value));
      }
      cur = cur.parent;
    }
    keys.reverse();
    for (const key of keys) {
      if (data === undefined) return null;
      let current = rule;
      if (current.type & XML.INDEXED_ARRAY) {
        // XML: элементы – записи с именем префикса; YAML/JSON – последовательность.
        const prefix = current.prefix ?? '';
        const itemRule = (current.rules as Record<string, Rule>)[prefix];
        if (!itemRule) return null;
        if (data !== undefined && data.kind === 'list') {
          const idx = Number(key);
          if (!Number.isInteger(idx) || idx < 0 || idx >= data.items.length) return null;
          rule = itemRule;
          data = data.items[idx];
          continue;
        }
        if (data.kind !== 'map') return null;
        const item = data.entries.get(key);
        if (!item) return null;
        rule = itemRule;
        data = item;
        continue;
      }
      if (data.kind !== 'map') return null;
      const next = (current.rules as Record<string, Rule>)[key];
      if (!next) return null;
      rule = next;
      data = data.entries.get(key);
    }
    // Элемент последовательности под INDEXED_ARRAY: правило и данные – по индексу.
    if (best.parent !== null && best.parent.kind === 'sequence' && rule.type & XML.INDEXED_ARRAY) {
      const itemRule = (rule.rules as Record<string, Rule>)[rule.prefix ?? ''];
      if (itemRule) rule = itemRule;
      if (data !== undefined && data.kind === 'list') {
        const idx = best.parent.items.indexOf(best);
        if (idx >= 0 && idx < data.items.length) data = data.items[idx];
      }
    }
  }

  if (data === undefined || data.kind !== 'map') {
    // Fallback: контекст zabbix_export (поведение до X2b).
    const zbxRule = (root.rules as Record<string, Rule>).zabbix_export;
    const zbx = value.entries.get('zabbix_export');
    if (zbx === undefined || zbx.kind !== 'map') return null;
    return { rule: zbxRule, data: zbx, siblings: (zbxRule.rules ?? {}) as Record<string, Rule> };
  }
  return { rule, data, siblings: (rule.rules ?? {}) as Record<string, Rule> };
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
      const info = parseDocument(text, document.languageId);
      if (!info.version) return [];

      const offset = document.offsetAt(position);
      const ctx = contextFromInfo(info, offset, info.version, schemasDir, text);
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
