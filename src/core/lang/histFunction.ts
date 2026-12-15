/**
 * Порт `CHistFunctionParser`: history-функция нового синтаксиса
 * `last(/host/key,#1:now/h)`. Первый параметр – запрос (`CQueryParser`),
 * второй – период (`CPeriodParser`), остальные – кавычки/числа/макросы.
 *
 * Любая неудача параметра выходит из цикла разбора (PHP `break 2/3`) –
 * функция целиком не разбирается; восстановление после ошибок делает
 * внешний парсер выражения.
 */
import type { HistParam, MacroResult } from '../../../docs/contracts/lang';
import { strtrPairs } from './php';
import { parseNumber } from './number';
import { parsePeriod } from './interval';
import { parseQuery } from './query';
import {
  parseLldMacro,
  parseLldMacroFunction,
  parseUserMacro,
  parseUserMacroFunction,
} from './macro';

export interface HistFunctionResult {
  length: number;
  match: string;
  function: string;
  parameters: HistParam[];
}

export interface HistFunctionOptions {
  usermacros?: boolean;
  lldmacros?: boolean;
  calculated?: boolean;
  hostMacro?: boolean;
  hostMacroN?: boolean;
  emptyHost?: boolean;
  /** По умолчанию true (экранирование `\"`/`\\` в кавычках). */
  escapeBackslashes?: boolean;
}

const STATE_NEW = 0;
const STATE_END = 1;
const STATE_QUOTED = 3;
const STATE_END_OF_PARAMS = 4;

export function parseHistFunction(
  source: string,
  pos: number,
  options: HistFunctionOptions = {},
): HistFunctionResult | null {
  const m = /^([a-z_]+)\(/.exec(source.slice(pos));
  if (m === null) {
    return null;
  }

  let p = pos + m[0].length;

  const parameters: HistParam[] = [];
  const res = parseFunctionParameters(source, p, parameters, options);
  if (!res.ok) {
    return null;
  }
  p = res.end;

  return {
    length: p - pos,
    match: source.slice(pos, p),
    function: m[1],
    parameters,
  };
}

function parseFunctionParameters(
  source: string,
  pos: number,
  parameters: HistParam[],
  options: HistFunctionOptions,
): { ok: boolean; end: number } {
  let p = pos;
  let state = STATE_NEW;
  let num = 0;

  while (p < source.length) {
    let exitLoop = false;

    switch (state) {
      case STATE_NEW: {
        if (source[p] !== ' ') {
          if (num === 0) {
            const query = parseQuery(source, p, {
              usermacros: options.usermacros,
              lldmacros: options.lldmacros,
              calculated: options.calculated,
              hostMacro: options.hostMacro,
              hostMacroN: options.hostMacroN,
              emptyHost: options.emptyHost,
            });
            if (query !== null) {
              parameters[num] = {
                type: 'query',
                range: { start: p, end: p + query.length },
                match: query.match,
                query,
                period: null,
              };
              p += query.length - 1;
              state = STATE_END;
            } else {
              exitLoop = true;
            }
          } else if (num === 1) {
            switch (source[p]) {
              case ',':
                parameters[num++] = emptyParam(p);
                break;
              case ')':
                parameters[num] = emptyParam(p);
                state = STATE_END_OF_PARAMS;
                break;
              case '"':
                parameters[num] = {
                  type: 'quoted',
                  range: { start: p, end: p + 1 },
                  match: '"',
                  query: null,
                  period: null,
                };
                state = STATE_QUOTED;
                break;
              default: {
                const period = parsePeriod(source, p, {
                  usermacros: options.usermacros,
                  lldmacros: options.lldmacros,
                });
                if (period !== null) {
                  parameters[num] = {
                    type: 'period',
                    range: { start: p, end: p + period.length },
                    match: period.match,
                    query: null,
                    period,
                  };
                  p += period.length - 1;
                  state = STATE_END;
                } else {
                  exitLoop = true;
                }
              }
            }
          } else {
            switch (source[p]) {
              case ',':
                parameters[num++] = emptyParam(p);
                break;
              case ')':
                parameters[num] = emptyParam(p);
                state = STATE_END_OF_PARAMS;
                break;
              case '"':
                parameters[num] = {
                  type: 'quoted',
                  range: { start: p, end: p + 1 },
                  match: '"',
                  query: null,
                  period: null,
                };
                state = STATE_QUOTED;
                break;
              default: {
                const unquoted = parseUnquoted(source, p, options);
                if (unquoted !== null) {
                  parameters[num] = {
                    type: 'unquoted',
                    range: { start: p, end: p + unquoted.length },
                    match: unquoted.match,
                    query: null,
                    period: null,
                  };
                  p += unquoted.length - 1;
                  state = STATE_END;
                } else {
                  exitLoop = true;
                }
              }
            }
          }
        }
        break;
      }

      case STATE_END: {
        switch (source[p]) {
          case ' ':
            break;
          case ',':
            state = STATE_NEW;
            num++;
            break;
          case ')':
            state = STATE_END_OF_PARAMS;
            break;
          default:
            exitLoop = true;
        }
        break;
      }

      case STATE_QUOTED: {
        const param = parameters[num];
        param.match += source[p];
        param.range = { start: param.range.start, end: param.range.start + param.match.length };

        if (!(options.escapeBackslashes ?? true)) {
          if (source[p] === '"' && source[p - 1] !== '\\') {
            state = STATE_END;
          }
          break;
        }

        if (source[p] === '\\') {
          if (p + 1 >= source.length || (source[p + 1] !== '"' && source[p + 1] !== '\\')) {
            exitLoop = true;
            break;
          }
          param.match += source[p + 1];
          param.range = { start: param.range.start, end: param.range.start + param.match.length };
          p++;
        } else if (source[p] === '"') {
          state = STATE_END;
        }
        break;
      }

      case STATE_END_OF_PARAMS:
        exitLoop = true;
        break;
    }

    if (exitLoop) {
      break;
    }
    p++;
  }

  if (state === STATE_END_OF_PARAMS) {
    return { ok: true, end: p };
  }
  return { ok: false, end: p };
}

function emptyParam(p: number): HistParam {
  return { type: 'empty', range: { start: p, end: p }, match: '', query: null, period: null };
}

/** Число с суффиксами, затем макросы (порядок как в конструкторе PHP). */
function parseUnquoted(
  source: string,
  pos: number,
  options: HistFunctionOptions,
): { length: number; match: string } | null {
  const number = parseNumber(source, pos, {
    withSizeSuffix: true,
    withTimeSuffix: true,
    withYear: true,
  });
  if (number !== null) {
    return { length: number.length, match: number.match };
  }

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
      return { length: macro.range.end - macro.range.start, match: macro.match };
    }
  }

  return null;
}

/** Значение параметра (`getParam`): кавычки сняты, расэкранированы. */
export function histParamValue(param: HistParam, escapeBackslashes = true): string {
  if (param.type !== 'quoted') {
    return param.match;
  }
  const inner = param.match.slice(1, -1);
  return escapeBackslashes
    ? strtrPairs(inner, [
        ['\\"', '"'],
        ['\\\\', '\\'],
      ])
    : strtrPairs(inner, [['\\"', '"']]);
}
