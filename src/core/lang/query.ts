/**
 * Порт `CQueryParser`: запрос `/host/key[фильтр]` – первый параметр
 * history-функций нового синтаксиса. Имя хоста – `CHostNameParser`, макрос
 * `{HOST.HOST}` (опции `hostMacro`/`hostMacroN`), звёздочка и пустой хост
 * (опции `calculated`/`emptyHost`); ключ – `CItemKey`; фильтр – `CFilterParser`
 * (только `calculated`).
 */
import type { FilterToken, LangRange } from '../../../docs/contracts/lang';
import { parseHostName } from './hostName';
import { parseItemKeyAt } from './itemKey';
import { parseMacro, type MacroRefType } from './macro';
import { parseFilter } from './filter';

export interface QueryResult {
  length: number;
  match: string;
  host: string;
  /** null – пустой хост (опция `emptyHost`). */
  hostRange: LangRange | null;
  item: string;
  itemRange: LangRange;
  filter: {
    range: LangRange;
    tokens: FilterToken[];
  } | null;
}

export interface QueryOptions {
  usermacros?: boolean;
  lldmacros?: boolean;
  calculated?: boolean;
  hostMacro?: boolean;
  hostMacroN?: boolean;
  emptyHost?: boolean;
}

export function parseQuery(
  source: string,
  pos: number,
  options: QueryOptions = {},
): QueryResult | null {
  let p = pos;
  if (source[p] !== '/') {
    return null;
  }
  p++;

  let host = '';
  let hostRange: LangRange | null = null;

  if (options.hostMacro || options.hostMacroN) {
    const refType: MacroRefType = options.hostMacroN ? 'numeric' : 'none';
    const macro = parseMacro(source, p, { macros: ['{HOST.HOST}'], refType });
    if (macro !== null) {
      hostRange = { start: p, end: p + macro.length };
      host = macro.match;
      p += macro.length;
    }
  }

  if (hostRange === null) {
    if (options.calculated && source[p] === '*') {
      p++;
      host = '*';
      hostRange = { start: p - 1, end: p };
    } else {
      const hostName = parseHostName(source, p);
      if (hostName !== null) {
        hostRange = { start: p, end: p + hostName.length };
        host = hostName.match;
        p += hostName.length;
      } else if (options.emptyHost) {
        host = '';
        hostRange = null;
      } else {
        return null;
      }
    }
  }

  if (source[p] !== '/') {
    return null;
  }
  p++;

  let item = '';
  let itemRange: LangRange;

  if (options.calculated && source[p] === '*') {
    p++;
    item = '*';
    itemRange = { start: p - 1, end: p };
  } else {
    const itemKey = parseItemKeyAt(source, p);
    // PHP: PARSE_FAIL только у пустого ключа; SUCCESS_CONT (хвостовой мусор)
    // запрос принимает – мусор разберёт парсер параметров функции.
    if (itemKey.key === '') {
      return null;
    }
    item = source.slice(p, itemKey.range.end);
    itemRange = itemKey.range;
    p = itemKey.range.end;
  }

  let filter: QueryResult['filter'] = null;
  if (options.calculated) {
    const filterResult = parseFilter(source, p, {
      usermacros: options.usermacros,
      lldmacros: options.lldmacros,
    });
    if (filterResult !== null) {
      filter = {
        range: { start: p, end: p + filterResult.length },
        tokens: filterResult.tokens,
      };
      p += filterResult.length;
    }
  }

  return {
    length: p - pos,
    match: source.slice(pos, p),
    host,
    hostRange,
    item,
    itemRange,
    filter,
  };
}
