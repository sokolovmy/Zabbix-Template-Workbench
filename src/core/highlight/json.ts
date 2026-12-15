/**
 * H1: лексер JSON для подсветки `posts` при `post_type: JSON` (карточка H1).
 * Ключи (строка перед ':') – `property`, остальные строки – `string`, числа –
 * `number`, true/false/null – `keyword`, пунктуация – `operator`. Строки
 * читаются с экранированием (`\"`, `\\`, `\uXXXX`…); незакрытая строка lasts
 * до конца входа. Позиции – UTF-16-смещения входа.
 */

export type JsonTokenKind = 'string' | 'property' | 'number' | 'keyword' | 'operator';

export interface JsonToken {
  start: number;
  end: number;
  kind: JsonTokenKind;
}

function isDigit(ch: string): boolean {
  return ch >= '0' && ch <= '9';
}

export function lexJson(text: string): JsonToken[] {
  const tokens: JsonToken[] = [];
  const len = text.length;
  let p = 0;

  while (p < len) {
    const ch = text[p];

    if (ch === ' ' || ch === '\t' || ch === '\n' || ch === '\r') {
      p++;
      continue;
    }

    // строки: ключ или значение
    if (ch === '"') {
      let end = p + 1;
      while (end < len) {
        const c = text[end];
        if (c === '\\') {
          end += 2;
          continue;
        }
        if (c === '"') {
          end++;
          break;
        }
        end++;
      }
      end = Math.min(end, len);
      const kind: JsonTokenKind = nextNonSpace(text, end) === ':' ? 'property' : 'string';
      tokens.push({ start: p, end, kind });
      p = end;
      continue;
    }

    // числа
    if (ch === '-' || isDigit(ch)) {
      let end = p;
      if (text[end] === '-') end++;
      while (end < len && isDigit(text[end])) end++;
      if (text[end] === '.') {
        end++;
        while (end < len && isDigit(text[end])) end++;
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
      tokens.push({ start: p, end, kind: 'number' });
      p = end;
      continue;
    }

    // true / false / null
    if (text.startsWith('true', p) && !isIdPart(text[p + 4] ?? '')) {
      tokens.push({ start: p, end: p + 4, kind: 'keyword' });
      p += 4;
      continue;
    }
    if (text.startsWith('false', p) && !isIdPart(text[p + 5] ?? '')) {
      tokens.push({ start: p, end: p + 5, kind: 'keyword' });
      p += 5;
      continue;
    }
    if (text.startsWith('null', p) && !isIdPart(text[p + 4] ?? '')) {
      tokens.push({ start: p, end: p + 4, kind: 'keyword' });
      p += 4;
      continue;
    }

    // пунктуация
    tokens.push({ start: p, end: p + 1, kind: 'operator' });
    p++;
  }

  return tokens;
}

function nextNonSpace(text: string, from: number): string {
  let i = from;
  while (
    i < text.length &&
    (text[i] === ' ' || text[i] === '\t' || text[i] === '\n' || text[i] === '\r')
  ) {
    i++;
  }
  return text[i] ?? '';
}

function isIdPart(ch: string): boolean {
  return (
    (ch >= 'a' && ch <= 'z') ||
    (ch >= 'A' && ch <= 'Z') ||
    (ch >= '0' && ch <= '9') ||
    ch === '_' ||
    ch === '$'
  );
}
