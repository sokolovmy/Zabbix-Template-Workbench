/**
 * S2: извлечение ссылок на айтемы из выражений триггеров и формул
 * вычисляемых айтемов через API `core/lang` (S1). Новый синтаксис –
 * history-функции с запросом `/host/key` (в т.ч. внутри math-функций);
 * старый (≤5.2) – `{host:key.func()}` и функция формулы `last(host:key)`.
 *
 * Позиции в результатах – координаты документа: диапазоны S1 сдвинуты на
 * начало значения поля. Пустой хост формулы (`//key`) – текущий шаблон;
 * хост-макрос (`{HOST.HOST}`) – не ссылка на файл (пропуск).
 */
import type { ExpressionItemRef } from './types';
import type { ExprToken, HistParam, LegacyToken, QueryInfo } from '../../../docs/contracts/lang';
import { parseExpression, parseLegacyExpression } from '../lang';

export interface ExpressionRefOptions {
  /** Текущий шаблон/хост – владелец выражения (пустой хост формулы). */
  host: string;
  /** LLD-макросы разрешены (прототипы триггеров/айтемов). */
  lldmacros: boolean;
  /** Формула вычисляемого айтема (иначе – выражение триггера). */
  calculated?: boolean;
  /** Версия файла – выбор парсера синтаксиса. */
  version: string;
}

function versionAtLeast(version: string, major: number, minor: number): boolean {
  const m = /^(\d+)\.(\d+)/.exec(version);
  if (m === null) {
    return false;
  }
  const vmaj = Number(m[1]);
  const vmin = Number(m[2]);
  return vmaj > major || (vmaj === major && vmin >= minor);
}

function shift(range: { start: number; end: number }, valueStart: number) {
  return { start: valueStart + range.start, end: valueStart + range.end };
}

function addQueryRef(
  param: HistParam,
  valueStart: number,
  out: ExpressionItemRef[],
  opts: ExpressionRefOptions,
): void {
  const query: QueryInfo | null = param.query;
  if (query === null) {
    return;
  }
  let host = query.host;
  if (host === '') {
    host = opts.host;
  }
  // хост-макрос разрешается в рантайме, а не в файле
  if (host.startsWith('{') || query.item === '') {
    return;
  }
  out.push({
    kind: opts.calculated === true ? 'formula_item' : 'expression_item',
    range: shift(param.range, valueStart),
    target: { kind: 'item', host, key: query.item },
    parts: {
      hostRange: query.hostRange === null ? null : shift(query.hostRange, valueStart),
      itemRange: shift(query.itemRange, valueStart),
    },
  });
}

/** Новый синтаксис: history-функции на верхнем уровне и внутри math-функций. */
function collectNewRefs(
  tokens: ExprToken[],
  valueStart: number,
  out: ExpressionItemRef[],
  opts: ExpressionRefOptions,
): void {
  for (const token of tokens) {
    if (token.kind === 'hist_function' && token.data?.type === 'hist_function') {
      const first = token.data.parameters[0];
      if (first !== undefined && first.type === 'query') {
        addQueryRef(first, valueStart, out, opts);
      }
    } else if (token.kind === 'math_function' && token.data?.type === 'math_function') {
      for (const param of token.data.parameters) {
        collectNewRefs(param.tokens, valueStart, out, opts);
      }
    }
  }
}

/** Старый синтаксис: `{host:key.func()}` и функция формулы `last(host:key)`. */
function collectLegacyRefs(
  tokens: LegacyToken[],
  valueStart: number,
  out: ExpressionItemRef[],
  opts: ExpressionRefOptions,
): void {
  for (const token of tokens) {
    if (token.kind === 'function_macro' && token.data?.type === 'function_macro') {
      const data = token.data;
      let host = data.host;
      if (host === '') {
        host = opts.host;
      }
      if (host.startsWith('{') || data.item === '') {
        continue;
      }
      out.push({
        kind: opts.calculated === true ? 'formula_item' : 'expression_item',
        range: shift(token.range, valueStart),
        target: { kind: 'item', host, key: data.item },
        parts: {
          hostRange: data.hostRange === null ? null : shift(data.hostRange, valueStart),
          itemRange: shift(data.itemRange, valueStart),
        },
      });
    } else if (
      opts.calculated === true &&
      token.kind === 'function' &&
      token.data?.type === 'function'
    ) {
      // старая формула: first-параметр функции – «host:key»
      const first = token.data.parameters[0];
      if (first === undefined) {
        continue;
      }
      const colon = first.value.indexOf(':');
      if (colon <= 0) {
        continue;
      }
      const host = first.value.slice(0, colon);
      const key = first.value.slice(colon + 1);
      if (key === '' || host.startsWith('{')) {
        continue;
      }
      const paramRange = shift(first.range, valueStart);
      out.push({
        kind: 'formula_item',
        range: shift(token.range, valueStart),
        target: { kind: 'item', host, key },
        parts: {
          hostRange: { start: paramRange.start, end: paramRange.start + colon },
          itemRange: { start: paramRange.start + colon + 1, end: paramRange.end },
        },
      });
    }
  }
}

/**
 * Разобрать значение выражения/формулы и вернуть ссылки на айтемы. При
 * ошибке нового синтаксиса (≥5.4) пробуется старый; ссылки из разобранного
 * даже с восстановлением текста не теряются.
 */
export function extractExpressionRefs(
  value: string,
  valueRange: { start: number; end: number },
  opts: ExpressionRefOptions,
): ExpressionItemRef[] {
  const calculated = opts.calculated === true;
  const out: ExpressionItemRef[] = [];
  const legacyOnly = !versionAtLeast(opts.version, 5, 4);

  const newOptions = calculated
    ? {
        usermacros: true,
        lldmacros: opts.lldmacros,
        calculated: true,
        hostMacro: true,
        emptyHost: true,
      }
    : { usermacros: true, lldmacros: opts.lldmacros };

  const legacyOptions = calculated
    ? { usermacros: true, lldmacros: opts.lldmacros, calculated: true, allowFuncOnly: true }
    : { lldmacros: opts.lldmacros, allowFuncOnly: true };

  if (legacyOnly) {
    const legacy = parseLegacyExpression(value, legacyOptions);
    collectLegacyRefs(legacy.tokens, valueRange.start, out, opts);
    return out;
  }

  const fresh = parseExpression(value, newOptions);
  if (fresh.errors.length === 0) {
    collectNewRefs(fresh.tokens, valueRange.start, out, opts);
    return out;
  }

  const legacy = parseLegacyExpression(value, legacyOptions);
  if (legacy.errors.length === 0) {
    collectLegacyRefs(legacy.tokens, valueRange.start, out, opts);
    return out;
  }

  // оба парсера с ошибками – берём ссылки из восстановления нового синтаксиса
  collectNewRefs(fresh.tokens, valueRange.start, out, opts);
  return out;
}
