/**
 * Порты `CSimpleIntervalParser`, `CRelativeTimeParser` и `CPeriodParser`
 * (коммит `zabbix.lock`): интервалы `0|N[smhdwMy]`, относительное время
 * `now[/yMwdhm][+-N[yMwdhms]]` и период `<sec|#num>:<time_shift>`.
 */
import type { LangRange, MacroResult } from '../../../docs/contracts/lang';
import { matchAnchored } from './php';
import {
  parseLldMacro,
  parseLldMacroFunction,
  parseUserMacro,
  parseUserMacroFunction,
} from './macro';

const TIME_SUFFIXES = 'smhdw';
const TIME_SUFFIXES_WITH_YEAR = 'smhdwMy';
const SUBSECOND_UNITS = 'ns|us|ms';
const MAX_INT32 = 2147483647n;

export interface MacroParserListOptions {
  usermacros?: boolean;
  lldmacros?: boolean;
}

function macroParsers(
  options: MacroParserListOptions,
): Array<(s: string, p: number) => MacroResult | null> {
  const parsers: Array<(s: string, p: number) => MacroResult | null> = [];
  if (options.usermacros) {
    parsers.push(parseUserMacro, parseUserMacroFunction);
  }
  if (options.lldmacros) {
    parsers.push(parseLldMacro, parseLldMacroFunction);
  }
  return parsers;
}

export interface SimpleIntervalResult {
  length: number;
  match: string;
}

export interface SimpleIntervalOptions extends MacroParserListOptions {
  negative?: boolean;
  withNs?: boolean;
  withYear?: boolean;
}

/** Порт `CSimpleIntervalParser`: `0..N[smhdwMy]|{$M}|{#M}|{{#M}.func()}`. */
export function parseSimpleInterval(
  source: string,
  pos: number,
  options: SimpleIntervalOptions = {},
): SimpleIntervalResult | null {
  const minus = options.negative ? '-?' : '';
  const suffixes = options.withYear ? TIME_SUFFIXES_WITH_YEAR : TIME_SUFFIXES;
  const units = options.withNs ? `${SUBSECOND_UNITS}|` : '';
  const pattern = `^(${minus}(0|[1-9][0-9]*)(${units}[${suffixes}]?)?)`;

  let p = pos;
  const match = matchAnchored(source, p, pattern);
  if (match !== null) {
    p += match.length;
  } else {
    for (const macroParser of macroParsers(options)) {
      const macro = macroParser(source, p);
      if (macro !== null) {
        p = macro.range.end;
        break;
      }
    }
  }

  if (p === pos) {
    return null;
  }

  return { length: p - pos, match: source.slice(pos, p) };
}

export type RelativeTimeToken =
  | { type: 'precision'; suffix: string }
  | { type: 'offset'; sign: string; value: string; suffix: string };

export interface RelativeTimeResult {
  length: number;
  match: string;
  tokens: RelativeTimeToken[];
}

/** Порт `CRelativeTimeParser`: `now[/yMwdhm][+-N[yMwdhms]]` и макросы. */
export function parseRelativeTime(
  source: string,
  pos: number,
  options: MacroParserListOptions = {},
): RelativeTimeResult | null {
  let p = pos;
  const tokens: RelativeTimeToken[] = [];

  if (!source.startsWith('now', p)) {
    return null;
  }
  p += 3;

  const parsePrecision = (): boolean => {
    if (source[p] !== '/') {
      return false;
    }
    let q = p + 1;
    const unit = matchAnchored(source, q, '^[yMwdhm]');
    if (unit !== null) {
      tokens.push({ type: 'precision', suffix: unit });
      q++;
    } else {
      const macro = parseMacros(source, q, options);
      if (macro === null) {
        return false;
      }
      q = macro.range.end;
    }
    p = q;
    return true;
  };

  const parseOffset = (): boolean => {
    const sign = matchAnchored(source, p, '^[+-]');
    if (sign === null) {
      return false;
    }
    let q = p + 1;
    const m = /^([0-9]+)([yMwdhms]?)/.exec(source.slice(q));
    if (m !== null) {
      if (BigInt(m[1]) > MAX_INT32) {
        return false;
      }
      tokens.push({ type: 'offset', sign, value: m[1], suffix: m[2] === '' ? 's' : m[2] });
      q += m[0].length;
    } else {
      const macro = parseMacros(source, q, options);
      if (macro === null) {
        return false;
      }
      q = macro.range.end;
    }
    p = q;
    return true;
  };

  while (parsePrecision() || parseOffset()) {
    // цикл как в PHP: пока разбирается точность или смещение
  }

  return { length: p - pos, match: source.slice(pos, p), tokens };
}

function parseMacros(
  source: string,
  pos: number,
  options: MacroParserListOptions,
): MacroResult | null {
  for (const macroParser of macroParsers(options)) {
    const macro = macroParser(source, pos);
    if (macro !== null) {
      return macro;
    }
  }
  return null;
}

export interface PeriodResult {
  length: number;
  match: string;
  /** `#num` или интервал. */
  secNum: string;
  secNumRange: LangRange;
  /** Сдвиг времени (`now/…`); null – нет. */
  timeShift: string | null;
  timeShiftRange: LangRange | null;
}

/** Порт `CPeriodParser`: `<sec|#num>[:<time_shift>]`. */
export function parsePeriod(
  source: string,
  pos: number,
  options: MacroParserListOptions = {},
): PeriodResult | null {
  let p = pos;
  let secNum = '';
  let timeShift = '';
  let secNumEnd = pos;

  const hash = matchAnchored(source, p, '^#[0-9]+');
  if (hash !== null) {
    secNum = hash;
    p += hash.length;
    secNumEnd = p;
  } else {
    const interval = parseSimpleInterval(source, p, { ...options, withYear: true });
    if (interval !== null) {
      secNum = interval.match;
      p += interval.length;
      secNumEnd = p;
    } else {
      return null;
    }
  }

  let timeShiftRange: LangRange | null = null;
  if (source[p] === ':') {
    const relative = parseRelativeTime(source, p + 1, options);
    if (relative !== null) {
      timeShift = relative.match;
      timeShiftRange = { start: p + 1, end: p + 1 + relative.length };
      p += relative.length + 1;
    }
  }

  return {
    length: p - pos,
    match: source.slice(pos, p),
    secNum,
    secNumRange: { start: pos, end: secNumEnd },
    timeShift: timeShift === '' ? null : timeShift,
    timeShiftRange,
  };
}
