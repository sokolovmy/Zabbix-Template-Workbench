/**
 * Порт `C10FunctionParser`: функция старого синтаксиса `name(params)` и
 * функция внутри функциональных макросов `{$X.func(…)}`/`{host:key.func(…)}`.
 *
 * Имя функции – только строчные латинские буквы; параметры – перечисление
 * `unquoted`/`quoted` (кавычки закрываются неэкранированной `"`).
 */
import type { FuncParam, LangRange } from '../../../docs/contracts/lang';

export interface Function10Result {
  length: number;
  match: string;
  /** Имя функции без параметров. */
  name: string;
  /** Сырой текст параметров между скобками. */
  parameters: string;
  /** Список параметров (`getParamsRaw().parameters`). */
  paramsRaw: FuncParam[];
}

function unquoteParam(raw: string): string {
  let unquoted = '';
  for (let p = 1; p < raw.length; p++) {
    if (raw[p] === '\\' && raw[p + 1] === '"') {
      continue;
    }
    unquoted += raw[p];
  }
  return unquoted.slice(0, -1);
}

export { unquoteParam };

/** Значение параметра (`getParam`/`getParams`). */
export function functionParamValue(param: FuncParam): string {
  return param.type === 'quoted' ? unquoteParam(param.raw) : param.raw;
}

const STATE_NEW = 0;
const STATE_END = 1;
const STATE_UNQUOTED = 2;
const STATE_QUOTED = 3;
const STATE_END_OF_PARAMS = 4;

export function parseFunction10(source: string, pos: number): Function10Result | null {
  let p = pos;
  while (p < source.length && source[p] >= 'a' && source[p] <= 'z') {
    p++;
  }
  if (p === pos) {
    return null;
  }

  const p2 = p;
  if (source[p] !== '(') {
    return null;
  }

  const params: FuncParam[] = [];
  let state = STATE_NEW;
  let num = 0;

  // for(1), switch state(2), switch char(3): PHP `break 2`/`break 3` выходят
  // из цикла без инкремента – $pos остаётся на текущем символе.
  for (p = p2 + 1; p < source.length; p++) {
    const char = source[p];
    let exitFor = false;

    switch (state) {
      case STATE_NEW: {
        switch (char) {
          case ' ':
            break;
          case ',':
            params[num++] = { type: 'unquoted', range: zero(p), raw: '', value: '' };
            break;
          case ')':
            params[num] = { type: 'unquoted', range: zero(p), raw: '', value: '' };
            state = STATE_END_OF_PARAMS;
            break;
          case '"':
            params[num] = { type: 'quoted', range: range(p, p + 1), raw: '"', value: '' };
            state = STATE_QUOTED;
            break;
          default:
            params[num] = {
              type: 'unquoted',
              range: range(p, p + 1),
              raw: char,
              value: char,
            };
            state = STATE_UNQUOTED;
        }
        break;
      }

      case STATE_END: {
        switch (char) {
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
            exitFor = true;
        }
        break;
      }

      case STATE_UNQUOTED: {
        switch (char) {
          case ')':
            state = STATE_END_OF_PARAMS;
            break;
          case ',':
            state = STATE_NEW;
            num++;
            break;
          default: {
            const param = params[num];
            param.raw += char;
            param.range = range(param.range.start, param.range.start + param.raw.length);
            param.value = param.raw;
          }
        }
        break;
      }

      case STATE_QUOTED: {
        const param = params[num];
        param.raw += char;
        param.range = range(param.range.start, param.range.start + param.raw.length);
        if (char === '"' && source[p - 1] !== '\\') {
          param.value = unquoteParam(param.raw);
          state = STATE_END;
        }
        break;
      }

      case STATE_END_OF_PARAMS:
        exitFor = true;
        break;
    }

    if (exitFor) {
      break;
    }
  }

  if (state !== STATE_END_OF_PARAMS) {
    return null;
  }

  const length = p - pos;

  return {
    length,
    match: source.slice(pos, p),
    name: source.slice(pos, p2),
    parameters: source.slice(p2 + 1, p - p2 - 2),
    paramsRaw: params,
  };
}

function zero(at: number): LangRange {
  return { start: at, end: at };
}

function range(start: number, end: number): LangRange {
  return { start, end };
}
