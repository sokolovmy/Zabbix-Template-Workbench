/**
 * Порт `CNumberParser`: число с необязательным суффиксом времени или байтов.
 *
 * Константы – из `defines.inc.php` коммита `zabbix.lock`: суффиксы времени
 * `smhdw` (+`My` с `with_year`), байтов `KMGT`; множители – двоичные для байтов
 * и SEC_PER_* для времени. Как в PHP (`$a += $b`), суффикс `M` при включённых
 * обоих суффиксах остаётся мебибайтом (таблица байтов строится первой).
 */
import type { MacroResult } from '../../../docs/contracts/lang';
import { matchAnchored } from './php';
import {
  parseLldMacro,
  parseLldMacroFunction,
  parseUserMacro,
  parseUserMacroFunction,
} from './macro';

const TIME_SUFFIXES = 'smhdw';
const TIME_SUFFIXES_WITH_YEAR = 'smhdwMy';
const SIZE_SUFFIXES = 'KMGT';

const TIME_MULTIPLIERS: Record<string, number> = {
  s: 1,
  m: 60,
  h: 3600,
  d: 86400,
  w: 604800,
  M: 2592000,
  y: 31536000,
};

const SIZE_MULTIPLIERS_BINARY: Record<string, number> = {
  K: 1024,
  M: 1048576,
  G: 1073741824,
  T: 1099511627776,
};

const SIZE_MULTIPLIERS_DECIMAL: Record<string, number> = {
  K: 1000,
  M: 1000000,
  G: 1000000000,
  T: 1000000000000,
};

/** `ZBX_PREG_NUMBER` / `ZBX_PREG_INT` (именованные группы PHP → группы 1/7). */
const ZBX_PREG_NUMBER = String.raw`(-?((\d+(\.\d*)?)|(\.\d+))([Ee][+-]?\d+)?)`;
const ZBX_PREG_INT = String.raw`(-?\d+)`;

export interface NumberOptions {
  usermacros?: boolean;
  lldmacros?: boolean;
  /** По умолчанию true. */
  withMinus?: boolean;
  /** По умолчанию true. */
  withFloat?: boolean;
  withSizeSuffix?: boolean;
  withTimeSuffix?: boolean;
  withYear?: boolean;
  /** По умолчанию true (1024 вместо 1000). */
  isBinarySize?: boolean;
}

export interface NumberParseResult {
  length: number;
  match: string;
  /** Число без суффикса; null, если разобран макрос. */
  number: string | null;
  suffix: string | null;
  /** `calcValue()`: число с учётом суффикса (0 для макроса). */
  value: number;
  /** Разобранный макрос (опции usermacros/lldmacros); иначе null. */
  macro: MacroResult | null;
}

export function parseNumber(
  source: string,
  pos: number,
  options: NumberOptions = {},
): NumberParseResult | null {
  const withMinus = options.withMinus ?? true;
  const withFloat = options.withFloat ?? true;
  const withSizeSuffix = options.withSizeSuffix ?? false;
  const withTimeSuffix = options.withTimeSuffix ?? false;
  const withYear = options.withYear ?? false;
  const isBinarySize = options.isBinarySize ?? true;

  const macroParsers: Array<(s: string, p: number) => MacroResult | null> = [];
  if (options.usermacros) {
    macroParsers.push(parseUserMacro, parseUserMacroFunction);
  }
  if (options.lldmacros) {
    macroParsers.push(parseLldMacro, parseLldMacroFunction);
  }

  for (const macroParser of macroParsers) {
    const macro = macroParser(source, pos);
    if (macro !== null) {
      return {
        length: macro.range.end - macro.range.start,
        match: macro.match,
        number: null,
        suffix: null,
        value: 0,
        macro,
      };
    }
  }

  let suffixes = '';
  const multipliers: Record<string, number> = {};
  if (withSizeSuffix) {
    suffixes += SIZE_SUFFIXES;
    const table = isBinarySize ? SIZE_MULTIPLIERS_BINARY : SIZE_MULTIPLIERS_DECIMAL;
    for (const [k, v] of Object.entries(table)) {
      // PHP `$suffix_multipliers += …`: существующие ключи не перезаписываются
      if (!(k in multipliers)) multipliers[k] = v;
    }
  }
  if (withTimeSuffix) {
    suffixes += withYear ? TIME_SUFFIXES_WITH_YEAR : TIME_SUFFIXES;
    for (const [k, v] of Object.entries(TIME_MULTIPLIERS)) {
      if (!(k in multipliers)) multipliers[k] = v;
    }
  }

  const numberPattern = withFloat ? ZBX_PREG_NUMBER : ZBX_PREG_INT;
  const pattern =
    withSizeSuffix || withTimeSuffix ? `${numberPattern}([${suffixes}]?)` : numberPattern;

  const match = matchAnchored(source, pos, pattern);
  if (match === null) {
    return null;
  }

  const numberMatch = matchAnchored(source, pos, numberPattern);
  if (numberMatch === null) {
    return null;
  }
  const suffix =
    (withSizeSuffix || withTimeSuffix) && match.length > numberMatch.length
      ? match[match.length - 1]
      : null;

  if (numberMatch[0] === '-' && !withMinus) {
    return null;
  }

  const value = Number(numberMatch) * (suffix !== null ? (multipliers[suffix] ?? 1) : 1);

  return {
    length: match.length,
    match,
    number: numberMatch,
    suffix,
    value,
    macro: null,
  };
}
