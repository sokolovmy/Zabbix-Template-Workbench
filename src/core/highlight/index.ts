/**
 * Подсветка вложенного кода в полях шаблона (контракт
 * `src/contracts/highlight.ts`). Обход AST ищет mapping'и с полями
 * вложенного кода:
 *
 * - `params` при `type: SCRIPT`/`BROWSER` – JavaScript;
 * - `parameters` шагов препроцессинга `type: JAVASCRIPT` – JavaScript;
 * - `posts` при `post_type: JSON` – JSON;
 * - `expression`/`recovery_expression` – выражения триггеров (в т.ч.
 *   прототипов и зависимостей): новый синтаксис ≥5.4 (`parseExpression`),
 *   старый ≤5.2 (`parseLegacyExpression`) – как выбор парсера в `core/semantic`;
 * - `params` при `type: CALCULATED` – формулы (`calculated`-опции).
 *
 * Токены парсеров/лексеров живут в координатах значения поля; карта
 * экранирования (`buildValueOffsets`) переводит их в координаты документа –
 * многострочные block-скаляры и экранированные кавычки отображаются точно.
 * Поле без карты (значение не воспроизводится) пропускается. `expression`
 * внутри `global_regex*` – регулярное выражение, а не выражение триггера
 * (как исключение в корпусе `core/lang`). Модуль не зависит от vscode API.
 */
import type { AstMappingNode, AstNode, AstScalarNode } from '../../contracts/ast';
import type { HighlightToken, HighlightTokenType, ValueOffsets } from '../../contracts/highlight';
import type { ExprToken, LegacyToken } from '../../contracts/lang';
import { parseExpression, parseLegacyExpression } from '../lang';
import { parseDocument } from '../document';
import { lexJavaScript } from './js';
import { lexJson } from './json';
import { buildValueOffsets } from './valueMap';

export type {
  BuildValueOffsets,
  CollectSemanticTokens,
  HighlightToken,
  HighlightTokenType,
  ValueOffsets,
} from '../../contracts/highlight';
export { buildValueOffsets, computeLineStarts, lineIndexOf } from './valueMap';
export { encodeSemanticTokens, encodeSegments } from './encode';
export type { EncodedSegment } from './encode';
export { lexJavaScript } from './js';
export type { JsToken, JsTokenKind } from './js';
export { lexJson } from './json';
export type { JsonToken, JsonTokenKind } from './json';

/** Версия файла ≥ major.minor (как выбор синтаксиса выражений в `core/semantic`). */
function versionAtLeast(version: string, major: number, minor: number): boolean {
  const m = /^(\d+)\.(\d+)/.exec(version);
  if (m === null) return false;
  const vmaj = Number(m[1]);
  const vmin = Number(m[2]);
  return vmaj > major || (vmaj === major && vmin >= minor);
}

/** Скаляр-строка с диапазоном значения (для полей с вложенным кодом). */
function stringScalar(node: AstNode | undefined): AstScalarNode | null {
  if (node === undefined || node.kind !== 'scalar' || node.implicit) return null;
  if (typeof node.value !== 'string') return null;
  if (node.valueRange === null) return null;
  return node;
}

/** Токен значения → токен документа через карту экранирования. */
function pushMapped(
  offsets: ValueOffsets,
  valueLen: number,
  start: number,
  end: number,
  type: HighlightTokenType,
  out: HighlightToken[],
): void {
  const s = Math.max(0, Math.min(start, valueLen));
  const e = Math.max(s, Math.min(end, valueLen));
  if (e <= s) return;
  const docStart = offsets[s];
  const docEnd = offsets[e];
  if (typeof docStart !== 'number' || typeof docEnd !== 'number') return;
  if (docEnd <= docStart) return;
  out.push({ start: docStart, end: docEnd, type });
}

function mapExprTokens(
  tokens: ExprToken[],
  offsets: ValueOffsets,
  valueLen: number,
  out: HighlightToken[],
): void {
  for (const t of tokens) {
    switch (t.kind) {
      case 'operator':
        pushMapped(offsets, valueLen, t.range.start, t.range.end, 'operator', out);
        break;
      case 'number':
        pushMapped(offsets, valueLen, t.range.start, t.range.end, 'number', out);
        break;
      case 'string':
        pushMapped(offsets, valueLen, t.range.start, t.range.end, 'string', out);
        break;
      case 'user_macro':
      case 'lld_macro':
      case 'macro':
      case 'functionid_macro':
        pushMapped(offsets, valueLen, t.range.start, t.range.end, 'macro', out);
        break;
      case 'hist_function': {
        if (t.data?.type !== 'hist_function') break;
        // имя функции; кавыченные параметры – строки
        pushMapped(
          offsets,
          valueLen,
          t.range.start,
          t.range.start + t.data.name.length,
          'function',
          out,
        );
        for (const param of t.data.parameters) {
          if (param.type === 'quoted') {
            pushMapped(offsets, valueLen, param.range.start, param.range.end, 'string', out);
          }
        }
        break;
      }
      case 'math_function': {
        if (t.data?.type !== 'math_function') break;
        // имя функции; вложенные выражения параметров – рекурсивно
        pushMapped(
          offsets,
          valueLen,
          t.range.start,
          t.range.start + t.data.name.length,
          'function',
          out,
        );
        for (const param of t.data.parameters) {
          mapExprTokens(param.tokens, offsets, valueLen, out);
        }
        break;
      }
      default:
        break;
    }
  }
}

function mapLegacyTokens(
  tokens: LegacyToken[],
  offsets: ValueOffsets,
  valueLen: number,
  out: HighlightToken[],
): void {
  for (const t of tokens) {
    switch (t.kind) {
      case 'operator':
        pushMapped(offsets, valueLen, t.range.start, t.range.end, 'operator', out);
        break;
      case 'number':
        pushMapped(offsets, valueLen, t.range.start, t.range.end, 'number', out);
        break;
      case 'string':
        pushMapped(offsets, valueLen, t.range.start, t.range.end, 'string', out);
        break;
      case 'macro':
      case 'user_macro':
      case 'lld_macro':
      case 'functionid_macro':
        pushMapped(offsets, valueLen, t.range.start, t.range.end, 'macro', out);
        break;
      case 'function_macro': {
        if (t.data?.type !== 'function_macro') break;
        const d = t.data;
        if (d.hostRange !== null) {
          pushMapped(offsets, valueLen, d.hostRange.start, d.hostRange.end, 'variable', out);
        }
        pushMapped(offsets, valueLen, d.itemRange.start, d.itemRange.end, 'variable', out);
        // имя функции (functionRange у function_macro включает параметры –
        // берём длину имени, чтобы не пересекаться с токенами параметров)
        pushMapped(
          offsets,
          valueLen,
          d.functionRange.start,
          d.functionRange.start + d.functionName.length,
          'function',
          out,
        );
        for (const param of d.parameters) {
          if (param.type === 'quoted') {
            pushMapped(offsets, valueLen, param.range.start, param.range.end, 'string', out);
          }
        }
        break;
      }
      case 'function': {
        if (t.data?.type !== 'function') break;
        const d = t.data;
        pushMapped(offsets, valueLen, d.functionRange.start, d.functionRange.end, 'function', out);
        for (const param of d.parameters) {
          pushMapped(
            offsets,
            valueLen,
            param.range.start,
            param.range.end,
            param.type === 'quoted' ? 'string' : 'variable',
            out,
          );
        }
        break;
      }
      default:
        break;
    }
  }
}

function addExpressionTokens(
  value: string,
  offsets: ValueOffsets,
  version: string,
  calculated: boolean,
  out: HighlightToken[],
): void {
  if (!versionAtLeast(version, 5, 4)) {
    const res = parseLegacyExpression(
      value,
      calculated
        ? { calculated: true, allowFuncOnly: true }
        : { lldmacros: true, allowFuncOnly: true },
    );
    mapLegacyTokens(res.tokens, offsets, value.length, out);
    return;
  }
  const res = parseExpression(
    value,
    calculated
      ? { usermacros: true, lldmacros: true, calculated: true, hostMacro: true, emptyHost: true }
      : { usermacros: true, lldmacros: true },
  );
  mapExprTokens(res.tokens, offsets, value.length, out);
}

function addFieldTokens(
  text: string,
  scalar: AstScalarNode,
  kind: 'js' | 'json' | 'expression' | 'formula',
  version: string,
  format: 'yaml' | 'xml' | 'json',
  out: HighlightToken[],
): void {
  const offsets = buildValueOffsets(text, scalar, format);
  if (offsets === null) return;
  const value = scalar.value as string;
  if (kind === 'js') {
    for (const t of lexJavaScript(value)) {
      pushMapped(offsets, value.length, t.start, t.end, t.kind, out);
    }
    return;
  }
  if (kind === 'json') {
    for (const t of lexJson(value)) {
      pushMapped(offsets, value.length, t.start, t.end, t.kind, out);
    }
    return;
  }
  addExpressionTokens(value, offsets, version, kind === 'formula', out);
}

function processMapping(
  node: AstMappingNode,
  text: string,
  version: string,
  format: 'yaml' | 'xml' | 'json',
  skipExpressions: boolean,
  out: HighlightToken[],
): void {
  const entries = new Map<string, AstNode>();
  for (const entry of node.entries) {
    const key = String(entry.key.value);
    if (!entries.has(key)) entries.set(key, entry.value);
  }

  const typeName = stringScalar(entries.get('type'))?.value;

  // params айтема/прототипа/правила LLD: скрипты и формулы
  const params = stringScalar(entries.get('params'));
  if (params !== null && typeName !== undefined) {
    if (typeName === 'SCRIPT' || typeName === 'BROWSER') {
      addFieldTokens(text, params, 'js', version, format, out);
    } else if (typeName === 'CALCULATED') {
      addFieldTokens(text, params, 'formula', version, format, out);
    }
  }

  // JavaScript препроцессинга: список `parameters` (в XML – объект с тегами
  // `parameter`), а в 5.0 – строка `params`.
  if (typeName === 'JAVASCRIPT') {
    const parameters = entries.get('parameters');
    const items =
      parameters?.kind === 'sequence'
        ? parameters.items
        : parameters?.kind === 'mapping'
          ? parameters.entries.map((e) => e.value)
          : [];
    for (const item of params === null ? items : [params, ...items]) {
      const scalar = stringScalar(item);
      if (scalar !== null) addFieldTokens(text, scalar, 'js', version, format, out);
    }
  }

  // тело HTTP-запроса при post_type: JSON
  if (stringScalar(entries.get('post_type'))?.value === 'JSON') {
    const posts = stringScalar(entries.get('posts'));
    if (posts !== null) addFieldTokens(text, posts, 'json', version, format, out);
  }

  // выражения триггеров/прототипов/зависимостей (не global_regex)
  if (!skipExpressions) {
    for (const key of ['expression', 'recovery_expression'] as const) {
      const value = stringScalar(entries.get(key));
      if (value !== null) addFieldTokens(text, value, 'expression', version, format, out);
    }
  }
}

function walk(
  node: AstNode,
  text: string,
  version: string,
  format: 'yaml' | 'xml' | 'json',
  skipExpressions: boolean,
  out: HighlightToken[],
): void {
  switch (node.kind) {
    case 'document':
      walk(node.root, text, version, format, skipExpressions, out);
      break;
    case 'entry': {
      const key = String(node.key.value);
      walk(node.value, text, version, format, skipExpressions || key.includes('global_regex'), out);
      break;
    }
    case 'sequence':
      for (const item of node.items) walk(item, text, version, format, skipExpressions, out);
      break;
    case 'mapping':
      processMapping(node, text, version, format, skipExpressions, out);
      for (const entry of node.entries) {
        // через entry: ключ обновляет флаг пропуска (global_regex)
        walk(entry, text, version, format, skipExpressions, out);
      }
      break;
    case 'scalar':
      break;
  }
}

/**
 * Токены подсветки вложенного кода: обход AST, разбор полей парсерами
 * `core/lang` и лексерми JS/JSON, перевод позиций через карту экранирования.
 * Токены отсортированы по `start` и не пересекаются.
 */
export function collectSemanticTokens(
  text: string,
  version: string,
  format: 'yaml' | 'xml' | 'json' = 'yaml',
): HighlightToken[] {
  const { document } = parseDocument(text, format);
  const tokens: HighlightToken[] = [];
  walk(document, text, version, format, false, tokens);
  tokens.sort((a, b) => a.start - b.start);
  return tokens;
}
