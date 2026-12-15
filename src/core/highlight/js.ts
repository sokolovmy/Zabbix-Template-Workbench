/**
 * H1: лексер JavaScript для подсветки `params` айтемов SCRIPT/BROWSER и
 * параметров препроцессинга JAVASCRIPT (карточка H1). Лёгкий сканер без
 * разбора выражений: ключевые слова, строки (включая шаблонные literals),
 * числа, комментарии, регулярные выражения (эвристика позиции), идентификаторы
 * (вызов функции – `function`), операторы. Позиции – UTF-16-смещения входа.
 *
 * Лексер не бросает исключений и не теряет текст: незакрытая строка/комментарий/
 * регулярка lasts до конца входа – токены остаются на своих местах.
 */

export type JsTokenKind =
  'keyword' | 'string' | 'number' | 'comment' | 'operator' | 'variable' | 'function' | 'regexp';

export interface JsToken {
  start: number;
  end: number;
  kind: JsTokenKind;
}

const KEYWORDS = new Set([
  'async',
  'await',
  'break',
  'case',
  'catch',
  'class',
  'const',
  'continue',
  'debugger',
  'default',
  'delete',
  'do',
  'else',
  'enum',
  'export',
  'extends',
  'false',
  'finally',
  'for',
  'function',
  'if',
  'import',
  'in',
  'instanceof',
  'new',
  'null',
  'of',
  'return',
  'super',
  'switch',
  'this',
  'throw',
  'true',
  'try',
  'typeof',
  'undefined',
  'var',
  'void',
  'while',
  'with',
  'yield',
]);

/** После этих токенов '/' начинается регулярное выражение, а не деление. */
const REGEX_ALLOWED_AFTER = new Set([
  ',',
  '=',
  '(',
  '[',
  '!',
  '&',
  '|',
  '?',
  '{',
  '}',
  ';',
  ':',
  '+',
  '-',
  '*',
  '%',
  '^',
  '~',
  '<',
  '>',
  '\n',
]);

const REGEX_KEYWORDS = new Set([
  'return',
  'typeof',
  'instanceof',
  'in',
  'of',
  'new',
  'delete',
  'void',
  'case',
  'do',
  'else',
  'yield',
  'await',
]);

const OPERATORS = [
  '>>>=',
  '...',
  '===',
  '!==',
  '**=',
  '<<=',
  '>>=',
  '>>>',
  '&&=',
  '||=',
  '??=',
  '==',
  '!=',
  '<=',
  '>=',
  '&&',
  '||',
  '??',
  '?.',
  '++',
  '--',
  '+=',
  '-=',
  '*=',
  '/=',
  '%=',
  '&=',
  '|=',
  '^=',
  '=>',
  '**',
  '<<',
  '>>',
];

function isIdStart(ch: string): boolean {
  return (ch >= 'a' && ch <= 'z') || (ch >= 'A' && ch <= 'Z') || ch === '_' || ch === '$';
}

function isIdPart(ch: string): boolean {
  return isIdStart(ch) || (ch >= '0' && ch <= '9');
}

function isDigit(ch: string): boolean {
  return ch >= '0' && ch <= '9';
}

export function lexJavaScript(text: string): JsToken[] {
  const tokens: JsToken[] = [];
  const len = text.length;
  let p = 0;
  /** Последний значимый символ перед текущей позицией (для эвристики regex). */
  let lastSignificant = '';

  while (p < len) {
    const ch = text[p];

    // пробелы
    if (ch === ' ' || ch === '\t' || ch === '\n' || ch === '\r') {
      p++;
      continue;
    }

    // комментарии
    if (ch === '/' && text[p + 1] === '/') {
      let end = p;
      while (end < len && text[end] !== '\n') end++;
      tokens.push({ start: p, end, kind: 'comment' });
      p = end;
      continue;
    }
    if (ch === '/' && text[p + 1] === '*') {
      let end = p + 2;
      while (end < len && !(text[end] === '*' && text[end + 1] === '/')) end++;
      end = Math.min(end + 2, len);
      tokens.push({ start: p, end, kind: 'comment' });
      p = end;
      lastSignificant = '';
      continue;
    }

    // строки и шаблонные literals
    if (ch === '"' || ch === "'" || ch === '`') {
      let end = p + 1;
      while (end < len) {
        const c = text[end];
        if (c === '\\') {
          end += 2;
          continue;
        }
        if (c === ch) {
          end++;
          break;
        }
        end++;
      }
      end = Math.min(end, len);
      tokens.push({ start: p, end, kind: 'string' });
      p = end;
      lastSignificant = ch;
      continue;
    }

    // числа
    if (isDigit(ch) || (ch === '.' && isDigit(text[p + 1] ?? ''))) {
      let end = p;
      if (ch === '0' && (text[p + 1] === 'x' || text[p + 1] === 'X')) {
        end = p + 2;
        while (end < len && /[0-9a-fA-F_]/.test(text[end])) end++;
      } else if (ch === '0' && (text[p + 1] === 'b' || text[p + 1] === 'B')) {
        end = p + 2;
        while (end < len && /[01_]/.test(text[end])) end++;
      } else if (ch === '0' && (text[p + 1] === 'o' || text[p + 1] === 'O')) {
        end = p + 2;
        while (end < len && /[0-7_]/.test(text[end])) end++;
      } else {
        while (end < len && (isDigit(text[end]) || text[end] === '_')) end++;
        if (text[end] === '.') {
          end++;
          while (end < len && (isDigit(text[end]) || text[end] === '_')) end++;
        }
        if (text[end] === 'e' || text[end] === 'E') {
          let e = end + 1;
          if (text[e] === '+' || text[e] === '-') e++;
          if (isDigit(text[e] ?? '')) {
            e++;
            while (e < len && isDigit(text[e])) e++;
            end = e;
          }
        }
      }
      // суффикс BigInt
      if (text[end] === 'n') end++;
      tokens.push({ start: p, end, kind: 'number' });
      p = end;
      lastSignificant = '0';
      continue;
    }

    // идентификаторы и ключевые слова
    if (isIdStart(ch)) {
      let end = p;
      while (end < len && isIdPart(text[end])) end++;
      const word = text.slice(p, end);
      let kind: JsTokenKind = 'variable';
      if (KEYWORDS.has(word)) {
        kind = 'keyword';
      } else {
        // вызов функции: идентификатор перед '('
        let q = end;
        while (q < len && (text[q] === ' ' || text[q] === '\t')) q++;
        if (text[q] === '(') kind = 'function';
      }
      tokens.push({ start: p, end, kind });
      p = end;
      lastSignificant = word[word.length - 1];
      continue;
    }

    // регулярное выражение или оператор '/'
    if (ch === '/') {
      const prevWord = lastWordBefore(text, p);
      const regexOk =
        (lastSignificant === '' && prevWord === '') ||
        REGEX_ALLOWED_AFTER.has(lastSignificant) ||
        REGEX_KEYWORDS.has(prevWord);
      if (regexOk) {
        let end = p + 1;
        let inClass = false;
        let closed = false;
        while (end < len) {
          const c = text[end];
          if (c === '\\') {
            end += 2;
            continue;
          }
          if (c === '\n') break;
          if (c === '[') inClass = true;
          else if (c === ']') inClass = false;
          else if (c === '/' && !inClass) {
            end++;
            closed = true;
            break;
          }
          end++;
        }
        if (closed) {
          while (end < len && isIdStart(text[end])) end++;
          tokens.push({ start: p, end, kind: 'regexp' });
          p = end;
          lastSignificant = '/';
          continue;
        }
      }
    }

    // операторы и пунктуация
    let opLen = 1;
    for (const op of OPERATORS) {
      if (text.startsWith(op, p)) {
        opLen = op.length;
        break;
      }
    }
    tokens.push({ start: p, end: p + opLen, kind: 'operator' });
    lastSignificant = text[p];
    p += opLen;
  }

  return tokens;
}

/** Последнее слово-идентификатор перед позицией pos (для эвристики regex). */
function lastWordBefore(text: string, pos: number): string {
  let end = pos - 1;
  while (end >= 0 && (text[end] === ' ' || text[end] === '\t' || text[end] === '\n')) end--;
  if (end < 0 || !isIdPart(text[end])) return '';
  let start = end;
  while (start >= 0 && isIdPart(text[start])) start--;
  return text.slice(start + 1, end + 1);
}
