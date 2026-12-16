/**
 * Контракт P3: парсер JSON шаблонов Zabbix (docs/contracts/json.ts).
 *
 * Разбор через `jsonc-parser` (строгий режим: `disallowComments`, без trailing
 * comma) с достройкой AST (docs/contracts/ast.ts) и acceptance-классом
 * `CJsonImportReader::read()` = `json_decode($string, true)` (коммит
 * `zabbix.lock`). jsonc-parser мягче PHP там, где Zabbix ошибается, поэтому
 * правила читалки накладываются поверх:
 * - вложенность контейнеров не глубже 511 («Maximum stack depth exceeded»);
 * - документ-`null` отклоняется (`json_decode` возвращает null – читалка бросает);
 * - одиночный суррогат в строке – ошибка («Single unpaired UTF-16 surrogate»);
 * - дубликаты ключей – НЕ ошибка (значение последнего, позиция первого –
 *   нормализует `valueFromAst`); порядок ключей – порядок исходного текста.
 *
 * Скаляры: строки – style `double` (`valueRange` – контент внутри кавычек),
 * числа/boolean/null – style `plain` (`valueRange` = `range`); контейнеры и
 * записи – style `flow`. Ошибки копятся в `errors`, дерево частичное; парсер
 * не бросает исключение (глубокий текст отсекается сканером до `parseTree`,
 * чтобы не словить stack overflow).
 */
import { createScanner, parseTree } from 'jsonc-parser';
import type { Node as JsonNode, ParseError } from 'jsonc-parser';
import type {
  AstDocumentNode,
  AstEntryNode,
  AstMappingNode,
  AstNode,
  AstParseError,
  AstRange,
  AstScalarNode,
  AstSequenceNode,
} from '../../../docs/contracts/ast';
import type { JsonParseResult } from '../../../docs/contracts/json';
import { implicitNull } from './inline';

/** PHP `json_decode`: 511 уровней вложенности – максимум, 512 – ошибка. */
const MAX_DEPTH = 511;

// Коды токенов jsonc-parser (SyntaxKind – const enum, берём стабильные числа).
const OPEN_BRACE = 1;
const CLOSE_BRACE = 2;
const OPEN_BRACKET = 3;
const CLOSE_BRACKET = 4;
const EOF = 17;

/** ParseErrorCode (jsonc-parser) → сообщение в стиле парсеров ядра. */
const PARSE_ERROR_MESSAGES: Record<number, string> = {
  1: 'Invalid symbol',
  2: 'Invalid number format',
  3: 'Property name expected',
  4: 'Value expected',
  5: 'Colon expected',
  6: 'Comma expected',
  7: '"}" expected',
  8: '"]" expected',
  9: 'Unexpected content after end of value',
  10: 'Comments are not allowed in JSON',
  11: 'Unclosed comment',
  12: 'Unterminated string',
  13: 'Unexpected end of number',
  14: 'Invalid unicode escape',
  15: 'Invalid escape character',
  16: 'Invalid character',
};

/** Есть ли в строке непарный суррогат (высокий без низкого или одиночный низкий). */
function hasLoneSurrogate(s: string): boolean {
  for (let i = 0; i < s.length; i++) {
    const code = s.charCodeAt(i);
    if (code >= 0xd800 && code <= 0xdbff) {
      const next = i + 1 < s.length ? s.charCodeAt(i + 1) : NaN;
      if (!(next >= 0xdc00 && next <= 0xdfff)) return true;
      i++; // пара high+low – корректна
    } else if (code >= 0xdc00 && code <= 0xdfff) {
      return true; // низкий без пары
    }
  }
  return false;
}

class JsonParser {
  private readonly errors: AstParseError[] = [];
  private readonly lineStarts: number[] = [0];

  constructor(private readonly text: string) {
    for (let i = 0; i < text.length; i++) {
      if (text[i] === '\n') this.lineStarts.push(i + 1);
    }
  }

  private lineAt(offset: number): number {
    let lo = 0;
    let hi = this.lineStarts.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (this.lineStarts[mid] <= offset) lo = mid;
      else hi = mid - 1;
    }
    return lo + 1;
  }

  private err(message: string, range: AstRange): void {
    this.errors.push({ message, range, line: this.lineAt(range.start) });
  }

  private rangeOf(node: JsonNode): AstRange {
    return { start: node.offset, end: node.offset + node.length };
  }

  parse(): JsonParseResult {
    // Лимит вложенности PHP – до parseTree (jsonc-parser падает на stack
    // overflow для очень глубокого текста; PHP в этом случае просто ошибается).
    const depthErr = this.scanDepth();
    if (depthErr) {
      this.err(depthErr.message, depthErr.range);
      return this.toResult(null);
    }

    const treeErrors: ParseError[] = [];
    const tree = parseTree(this.text, treeErrors, { disallowComments: true });
    for (const e of treeErrors) {
      this.err(PARSE_ERROR_MESSAGES[e.error] ?? 'Invalid JSON', {
        start: e.offset,
        end: e.offset + e.length,
      });
    }

    if (tree) {
      // Верхний уровень `null`: json_decode возвращает null → читалка бросает.
      // Только когда документ в остальном валиден (иначе уже есть ошибки).
      if (tree.type === 'null' && treeErrors.length === 0) {
        this.err('Top-level null is not a valid Zabbix JSON document', this.rangeOf(tree));
      }
      this.checkSurrogates(tree);
    }

    return this.toResult(tree ?? null);
  }

  /** Итеративный скан вложенности; первая позиция, где глубина > MAX_DEPTH. */
  private scanDepth(): { message: string; range: AstRange } | null {
    const scanner = createScanner(this.text);
    let depth = 0;
    let token: number;
    do {
      token = scanner.scan();
      if (token === OPEN_BRACE || token === OPEN_BRACKET) {
        depth++;
        if (depth > MAX_DEPTH) {
          const offset = scanner.getTokenOffset();
          return {
            message: 'Maximum stack depth exceeded',
            range: { start: offset, end: offset + 1 },
          };
        }
      } else if (token === CLOSE_BRACE || token === CLOSE_BRACKET) {
        depth--;
      }
    } while (token !== EOF);
    return null;
  }

  /** Одиночные суррогаты в строках (ключи и значения) – ошибка, как в PHP. */
  private checkSurrogates(node: JsonNode): void {
    if (node.type === 'string') {
      if (typeof node.value === 'string' && hasLoneSurrogate(node.value)) {
        this.err('Single unpaired UTF-16 surrogate in unicode escape', this.rangeOf(node));
      }
      return;
    }
    for (const child of node.children ?? []) this.checkSurrogates(child);
  }

  // ---- построение AST ----

  private toResult(tree: JsonNode | null): JsonParseResult {
    const document: AstDocumentNode = {
      kind: 'document',
      range: { start: 0, end: this.text.length },
      valueRange: null,
      keyRange: null,
      parent: null,
      root: null as unknown as AstNode,
    };
    if (!tree) {
      const scalar = implicitNull(0);
      scalar.parent = document;
      document.root = scalar;
      return { document, errors: this.errors };
    }
    const root = this.build(tree);
    root.parent = document;
    document.root = root;
    return { document, errors: this.errors };
  }

  private build(node: JsonNode): AstNode {
    switch (node.type) {
      case 'object':
        return this.buildObject(node);
      case 'array':
        return this.buildArray(node);
      case 'string':
        return this.buildString(node);
      case 'number':
        return this.buildNumber(node);
      case 'boolean':
        return this.buildBoolean(node);
      case 'null':
        return this.buildNull(node);
      default: {
        // 'property' на верхнем уровне не встречается; на битом дереве – null.
        const scalar = implicitNull(node.offset);
        return scalar;
      }
    }
  }

  private buildObject(node: JsonNode): AstMappingNode {
    const map: AstMappingNode = {
      kind: 'mapping',
      style: 'flow',
      entries: [],
      range: this.rangeOf(node),
      valueRange: null,
      keyRange: null,
      parent: null,
    };
    for (const child of node.children ?? []) {
      if (child.type !== 'property') continue;
      const parts = child.children ?? [];
      const keyNode = parts[0];
      const valueNode = parts[1];
      if (!keyNode || keyNode.type !== 'string') continue;

      const key = this.buildString(keyNode);
      const expect = child.colonOffset !== undefined ? child.colonOffset + 1 : key.range.end;
      const value = valueNode ? this.build(valueNode) : implicitNull(expect);
      const entry: AstEntryNode = {
        kind: 'entry',
        style: 'flow',
        key,
        value,
        range: { start: key.range.start, end: Math.max(value.range.end, expect) },
        keyRange: key.range,
        valueRange: value.kind === 'scalar' && value.implicit ? null : value.range,
        parent: map,
      };
      key.parent = entry;
      value.parent = entry;
      map.entries.push(entry);
    }
    return map;
  }

  private buildArray(node: JsonNode): AstSequenceNode {
    const seq: AstSequenceNode = {
      kind: 'sequence',
      style: 'flow',
      items: [],
      range: this.rangeOf(node),
      valueRange: null,
      keyRange: null,
      parent: null,
    };
    for (const child of node.children ?? []) {
      const item = this.build(child);
      item.parent = seq;
      seq.items.push(item);
    }
    return seq;
  }

  private buildString(node: JsonNode): AstScalarNode {
    const range = this.rangeOf(node);
    // valueRange – контент внутри кавычек (без самих кавычек).
    const valueRange =
      node.length >= 2 ? { start: node.offset + 1, end: node.offset + node.length - 1 } : range;
    return {
      kind: 'scalar',
      style: 'double',
      value: typeof node.value === 'string' ? node.value : String(node.value ?? ''),
      implicit: false,
      range,
      valueRange,
      keyRange: null,
      parent: null,
    };
  }

  private buildNumber(node: JsonNode): AstScalarNode {
    const range = this.rangeOf(node);
    return {
      kind: 'scalar',
      style: 'plain',
      value: typeof node.value === 'number' ? node.value : Number(node.value),
      implicit: false,
      range,
      valueRange: range,
      keyRange: null,
      parent: null,
    };
  }

  private buildBoolean(node: JsonNode): AstScalarNode {
    const range = this.rangeOf(node);
    return {
      kind: 'scalar',
      style: 'plain',
      value: node.value === true,
      implicit: false,
      range,
      valueRange: range,
      keyRange: null,
      parent: null,
    };
  }

  private buildNull(node: JsonNode): AstScalarNode {
    const range = this.rangeOf(node);
    return {
      kind: 'scalar',
      style: 'plain',
      value: null,
      implicit: false,
      range,
      valueRange: range,
      keyRange: null,
      parent: null,
    };
  }
}

export function parseJson(text: string): JsonParseResult {
  return new JsonParser(text).parse();
}
