/**
 * Вспомогательные функции портов PHP-парсеров (коммит `zabbix.lock`).
 *
 * Позиции – UTF-16-смещения в JS-строке; PHP-код оперирует байтами, для
 * ASCII-синтаксисов Zabbix это совпадает (не-BMP символы в полях шаблонов
 * не встречаются – см. docs/handoff/S1.md).
 */
import type { LangError, LangRange } from '../../../docs/contracts/lang';

/** `isset($source[$p])` из PHP. */
export function at(source: string, p: number): string | undefined {
  return p >= 0 && p < source.length ? source[p] : undefined;
}

/** Пробелы `CExpressionParser::WHITESPACES` / `C10TriggerExpression::$spaceChars`. */
export function isSpace(char: string): boolean {
  return char === ' ' || char === '\r' || char === '\n' || char === '\t';
}

/**
 * `CParser::errorPosMessage()`: фрагмент текста от позиции, обрезанный до 50
 * символов с хвостом ' ...'.
 */
export function errorChunk(source: string, pos: number): string {
  const chunk = source.slice(pos);
  return chunk.length > 50 ? `${chunk.slice(0, 50)} ...` : chunk;
}

/** Ошибка с нулевым диапазоном в точке `pos` (PHP хранит одну позицию). */
export function errorAt(code: LangError['code'], message: string, pos: number): LangError {
  return { code, message, range: { start: pos, end: pos } };
}

/** `incorrect syntax near "…"` – сообщение по умолчанию `CParser`. */
export function syntaxNear(source: string, pos: number): LangError {
  return errorAt('unexpected-token', `incorrect syntax near "${errorChunk(source, pos)}"`, pos);
}

/**
 * Регулярка с якорем `^` на срезе – как `preg_match('/^…/', substr($source, $pos))`.
 * Возвращает совпадение или null.
 */
export function matchAnchored(source: string, pos: number, pattern: string): string | null {
  const m = new RegExp(`^${pattern}`).exec(source.slice(pos));
  return m ? m[0] : null;
}

/** Диапазон [start, start+length). */
export function rangeOf(start: number, length: number): LangRange {
  return { start, end: start + length };
}

/**
 * Цитируемая строка `"…"` с экранированием только `\"` и `\\` – общий regex
 * `parseString()` у `CExpressionParser`, `C10TriggerExpression`, `CFilterParser`.
 */
export function parseQuotedString(
  source: string,
  pos: number,
): { length: number; match: string } | null {
  const m = /^"(?:[^"\\]|\\["\\])*"/.exec(source.slice(pos));
  return m === null ? null : { length: m[0].length, match: m[0] };
}

/** PHP `strtr($value, $pairs)`: один проход слева направо, самый длинный ключ. */
export function strtrPairs(value: string, pairs: Array<readonly [string, string]>): string {
  let out = '';
  let p = 0;

  while (p < value.length) {
    let matched = false;
    for (const [from, to] of pairs) {
      if (value.startsWith(from, p)) {
        out += to;
        p += from.length;
        matched = true;
        break;
      }
    }
    if (!matched) {
      out += value[p];
      p++;
    }
  }

  return out;
}

/** `unquoteString()`: снять кавычки, расэкранировать `\"` и `\\` (strtr). */
export function unquoteString(value: string): string {
  return strtrPairs(value.slice(1, -1), [
    ['\\"', '"'],
    ['\\\\', '\\'],
  ]);
}

/**
 * Пропуск битого токена при восстановлении после ошибки: макрос `{…}`,
 * строка `"…"`, вызов функции `name(…)` – целиком (с учётом вложенности и
 * кавычек), иначе слово `[a-z0-9_.]+` или один символ. Возвращает позицию за
 * токеном (или конец).
 */
export function skipBadToken(source: string, p: number): number {
  const char = source[p];

  if (char === '{') {
    return skipBalanced(source, p, '{', '}');
  }
  if (char === '"') {
    return skipQuoted(source, p);
  }
  if (char !== undefined && /[a-z0-9_.]/.test(char)) {
    let q = p;
    while (q < source.length && /[a-z0-9_.]/.test(source[q])) {
      q++;
    }
    if (source[q] === '(') {
      return skipBalanced(source, q, '(', ')');
    }
    return q;
  }
  return p + 1;
}

/** Пропуск сбалансированной группы `open…close` с учётом кавычек. */
function skipBalanced(source: string, p: number, open: string, close: string): number {
  let depth = 1;
  let q = p + 1;

  while (q < source.length && depth > 0) {
    const c = source[q];
    if (c === '"') {
      q = skipQuoted(source, q);
      continue;
    }
    if (c === open) {
      depth++;
    } else if (c === close) {
      depth--;
    }
    q++;
  }

  return q;
}

/** Пропуск цитируемой строки от открывающей кавычки. */
function skipQuoted(source: string, p: number): number {
  let q = p + 1;
  while (q < source.length) {
    if (source[q] === '\\') {
      q += 2;
      continue;
    }
    if (source[q] === '"') {
      return q + 1;
    }
    q++;
  }
  return source.length;
}
