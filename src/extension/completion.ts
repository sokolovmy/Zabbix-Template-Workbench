/**
 * VS Code completion provider для Zabbix-шаблонов (карточки E2, X2b).
 * Использует ядро `src/core/complete/` и схемы из `schemas/`; контекст
 * находится по AST (форматы yaml/xml/json), вставки – по формату.
 */
import { suggest } from '../core/complete/suggest';
import { completeScript, scriptMacros } from './scriptComplete';
import * as fs from 'node:fs';
import * as path from 'node:path';
import type {
  CompletionContext,
  CompletionItem as ContractCompletionItem,
} from '../../docs/contracts/complete';
import type { AstDocumentNode, AstMappingNode, AstNode } from '../../docs/contracts/ast';
import type { Rule, ValueMapNode, ValueNode } from '../../docs/contracts/diagnostics';
import { escapeValue, templateValues } from './templateComplete';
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
  const root = rootRule(version, schemasDir);
  let found = lookup(info.document, root, position, text, info.format);
  if (info.format !== 'yaml' && (info.errors.length > 0 || found === null)) {
    // Недописанный XML или JSON не разбирается целиком: контекст ищется в
    // «починенной» копии (закрыты открытые элементы, убран недопечатанный токен).
    const repaired = repairForCompletion(text, position, info.format);
    if (repaired !== null) {
      const fixed = parseDocument(repaired.text, info.format);
      const again = lookup(fixed.document, root, repaired.position, repaired.text, info.format);
      if (again !== null) found = again;
    }
  }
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

function lookup(
  document: AstDocumentNode,
  root: Rule,
  position: number,
  text: string,
  format: DocumentInfo['format'],
): SchemaContext | null {
  return contextFromAst(document, valueFromAst(document), root, position, text, format);
}

/**
 * Копия текста для поиска контекста при дополнении недописанного XML или JSON.
 * XML: открытые к позиции элементы закрываются, недописанный тег `<pri` убирается.
 * JSON: убирается недописанный ключ в кавычках.
 */
function repairForCompletion(
  text: string,
  position: number,
  format: DocumentInfo['format'],
): { text: string; position: number } | null {
  let head = text.slice(0, position);
  if (format === 'json') {
    const partial = /(?<=[{,\[]\s*)"[^"\n]*$/.exec(head);
    if (!partial) return null;
    head = head.slice(0, partial.index);
    return { text: head, position: head.length };
  }
  if (format !== 'xml') return null;
  head = head.replace(/<\/?[\w:.-]*$/, '');
  const stack: string[] = [];
  const tag = /<(\/?)([\w:.-]+)[^<>]*?(\/?)>|<!--[\s\S]*?-->|<\?[\s\S]*?\?>/g;
  for (let m = tag.exec(head); m !== null; m = tag.exec(head)) {
    if (m[2] === undefined || m[3] === '/') continue;
    if (m[1] === '/') {
      const i = stack.lastIndexOf(m[2]);
      if (i !== -1) stack.length = i;
    } else {
      stack.push(m[2]);
    }
  }
  if (stack.length === 0) return null;
  const closing = stack
    .reverse()
    .map((name) => `</${name}>`)
    .join('');
  return { text: head + closing, position: head.length };
}

interface SchemaContext {
  rule: Rule;
  data: ValueMapNode;
  siblings: Record<string, Rule>;
}

/**
 * YAML: ключ дописывают на новой строке после последнего ключа объекта, то есть
 * позиция лежит за концом диапазона mapping. Объект определяется по отступу
 * строки: ближайший предыдущий mapping, у которого первый ключ стоит в той же
 * колонке, если между его концом и строкой курсора только пустые строки и
 * комментарии.
 */
function mappingByIndentation(
  document: AstDocumentNode,
  text: string,
  position: number,
): AstMappingNode | null {
  const lineStart = text.lastIndexOf('\n', position - 1) + 1;
  const prefix = text.slice(lineStart, position);
  if (!/^\s*[\w.-]*(:\s*[\w.-]*)?$/.test(prefix)) return null;
  const indent = (/^\s*/.exec(prefix) as RegExpExecArray)[0].length;
  let found: AstMappingNode | null = null;
  const visit = (node: AstNode): void => {
    if (node.kind === 'mapping') {
      const first = node.entries[0];
      if (first !== undefined && node.range.start < lineStart) {
        const keyStart = first.key.range.start;
        const column = keyStart - (text.lastIndexOf('\n', keyStart - 1) + 1);
        const between = text.slice(node.range.end, lineStart);
        if (
          column === indent &&
          (position > node.range.end || position === node.range.end) &&
          /^(\s|#[^\n]*)*$/.test(between) &&
          (found === null || node.range.start > found.range.start)
        ) {
          found = node;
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
  return found;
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
  text: string,
  format: DocumentInfo['format'],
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
  let best = holder.node;
  if (format === 'yaml') {
    const byIndent = mappingByIndentation(document, text, position);
    if (byIndent !== null) best = byIndent;
  }

  if (value.kind !== 'map') return null;
  let rule: Rule = root;
  let data: ValueNode | undefined = value;
  if (best !== null) {
    const keys: string[] = [];
    let cur: AstNode | null = best;
    while (cur !== null && cur.parent !== null) {
      if (cur.parent.kind === 'entry' && cur.parent.value === cur) {
        keys.push(String(cur.parent.key.value));
      } else if (cur.parent.kind === 'sequence') {
        // индекс элемента последовательности – шаг спуска по схеме
        keys.push(String(cur.parent.items.indexOf(cur as AstNode)));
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
      if (document.uri?.scheme === 'zbx-script') {
        if (!document.uri.path.endsWith('.zbxexpr')) {
          return completeScript(vscode, document, position);
        }
        const before = document.getText().slice(0, document.offsetAt(position));
        const macros = scriptMacros.get(document.uri.toString()) ?? [];
        const data = { macros, keys: [], hosts: {} };
        const found = suggest(before, 'expression', data, _context?.triggerKind === 0);
        return (found?.options ?? []).map((value) => {
          const item = new vscode.CompletionItem(value, vscode.CompletionItemKind.Value);
          const from = document.positionAt(before.length - found!.typed.length);
          item.range = new vscode.Range(from, position);
          return item;
        });
      }
      const text = document.getText();
      const info = parseDocument(text, document.languageId);
      if (!info.version) return [];

      const offset = document.offsetAt(position);
      const language = document.languageId;
      const found = templateValues(text, offset, language, _context?.triggerKind === 0);
      // `{` и `#` вызывают только подсказку макросов, не ключи схемы.
      const trigger = _context?.triggerCharacter;
      if ((trigger === '{' || trigger === '#' || trigger === '$') && !found?.typed.startsWith('{')) return [];
      if (trigger === '/' && !found?.values.some((v) => v.startsWith('/'))) return [];
      if (found && found.values.length > 0) {
        const range = new vscode.Range(position.translate(0, -found.typed.length), position);
        return found.values.map((value) => {
          const ci = new vscode.CompletionItem(value, vscode.CompletionItemKind.Value);
          ci.range = range;
          ci.insertText = escapeValue(value, language);
          return ci;
        });
      }
      const ctx = contextFromInfo(info, offset, info.version, schemasDir, text);
      if (!ctx) return [];

      const result = completeAt(ctx);
      return result.items.map((item) => toVscodeCompletionItem(item, vscode));
    },
  };

  const selector = [...DOCUMENT_SELECTOR, { scheme: 'zbx-script' }];
  return vscode.languages.registerCompletionItemProvider(selector, provider, '{', '#', '$', '/');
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
