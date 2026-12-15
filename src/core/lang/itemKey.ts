/**
 * Порт `CItemKey`: ключ айтема `key[参数, …]` с вложенными массивами и
 * кавычками. Идентификатор ключа – `[a-z0-9A-Z._-]` (копия `zbx_is_key_char()`
 * из `src/libs/zbxexpr/expr.c`).
 *
 * Восстановление после ошибок встроено в PHP-алгоритм: при неразобравшихся
 * параметрах результат содержит разобранный ключ и ошибку с позицией.
 */
import type {
  ItemKeyOptions,
  ItemKeyParam,
  ItemKeyParseResult,
  LangError,
  LangRange,
} from '../../../docs/contracts/lang';
import { errorAt, syntaxNear } from './php';
import { parseUserMacro } from './macro';
import { unquoteParam } from './function10';

/** `zbx_is_key_char()`. */
function isKeyChar(c: string): boolean {
  return (
    (c >= 'a' && c <= 'z') ||
    c === '.' ||
    c === '_' ||
    c === '-' ||
    (c >= 'A' && c <= 'Z') ||
    (c >= '0' && c <= '9')
  );
}

const STATE_NEW = 0;
const STATE_END = 1;
const STATE_UNQUOTED = 2;
const STATE_QUOTED = 3;
const STATE_END_OF_PARAMS = 4;

/**
 * `parseKeyParameters()`: for(1), switch state(2), switch char(3), foreach(4).
 * PHP `break 2/3/4` выходят из цикла for без инкремента.
 */
function parseKeyParameters(
  source: string,
  pos: number,
  params: ItemKeyParam[],
): { ok: boolean; end: number } {
  let state = STATE_NEW;
  let num = 0;
  let p = pos + 1;

  for (; p < source.length; p++) {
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
          case '[': {
            const nested: ItemKeyParam[] = [];
            let rp = p;
            const res = parseKeyParameters(source, rp, nested);
            rp = res.end;
            if (!res.ok) {
              // PHP `break 3`: выход из цикла, состояние остаётся STATE_NEW
              exitFor = true;
              break;
            }
            if (nested.some((n) => n.type === 'array')) {
              // PHP `break 4`: массив во массиве – весь разбор параметров падает
              exitFor = true;
              break;
            }
            const raw = source.slice(p, rp);
            params[num] = {
              type: 'array',
              raw,
              range: range(p, rp),
              value: raw.slice(1, -1),
              parameters: nested,
            };
            p = rp - 1;
            state = STATE_END;
            break;
          }
          case ']':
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
          case ']':
            state = STATE_END_OF_PARAMS;
            break;
          default:
            exitFor = true;
        }
        break;
      }

      case STATE_UNQUOTED: {
        switch (char) {
          case ']':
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

  return { ok: state === STATE_END_OF_PARAMS, end: p };
}

/**
 * Порт `CItemKey::parse($data, $offset)`: разбор ключа в позиции `pos`.
 * Внутренний вход для `CQueryParser` и старого синтаксиса; публичный API –
 * `parseItemKey()` (целиком строку).
 */
export function parseItemKeyAt(
  source: string,
  pos: number,
  options: ItemKeyOptions = {},
): ItemKeyParseResult {
  const errors: LangError[] = [];
  let p = pos;

  while (p < source.length && isKeyChar(source[p])) {
    p++;
  }

  if (p === pos) {
    errors.push(errorAt('empty', 'key is empty', pos));
    return { key: '', keyRange: zero(pos), parameters: [], range: zero(pos), errors };
  }

  let simpleCheck = false;

  // старые simple checks вида "ftp,{$PORT}"
  if (options.simpleChecks && source[p] === ',') {
    p++;
    const macro = parseUserMacro(source, p);
    if (macro !== null) {
      p = macro.range.end;
    } else {
      // как в PHP: символы '1'..'8' (строковое сравнение с '0' и '9')
      while (p < source.length && source[p] > '0' && source[p] < '9') {
        p++;
      }
    }
    simpleCheck = true;
  }

  const key = source.slice(pos, p);
  let p2 = p;
  const parameters: ItemKeyParam[] = [];

  if (!simpleCheck && source[p2] === '[') {
    const nested: ItemKeyParam[] = [];
    const res = parseKeyParameters(source, p2, nested);
    // PHP обновляет $p2 даже при неудаче
    p2 = res.end;
    if (res.ok) {
      const raw = source.slice(p, p2);
      parameters.push({
        type: 'array',
        raw,
        range: range(p, p2),
        value: raw.slice(1, -1),
        parameters: nested,
      });
      p = p2;
    }
  }

  const result: ItemKeyParseResult = {
    key,
    keyRange: range(pos, p),
    parameters,
    range: range(pos, p),
    errors,
  };

  if (p < source.length) {
    // PHP errorPos(substr($data, $offset), $p2 - $offset)
    const errPos = p2;
    errors.push(
      errPos >= source.length
        ? errorAt('unexpected-end', 'unexpected end of key', errPos)
        : syntaxNear(source, errPos),
    );
  }

  return result;
}

export function parseItemKey(text: string, options: ItemKeyOptions = {}): ItemKeyParseResult {
  return parseItemKeyAt(text, 0, options);
}

function zero(at: number): LangRange {
  return { start: at, end: at };
}

function range(start: number, end: number): LangRange {
  return { start, end };
}
