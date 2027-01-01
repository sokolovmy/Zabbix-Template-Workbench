/**
 * Значение в JSON и XML записано с экранированием (`\"`, `\n`, `&gt;`, CDATA).
 * Выражение разбирается декодированным, а `at` переводит позиции обратно в файл.
 */
const XML: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const JSON_ESC: Record<string, string> = { n: '\n', r: '\r', t: '\t', b: '\b', f: '\f' };

export function decodeWithMap(
  raw: string,
  format: 'json' | 'xml',
): { value: string; at: number[] } {
  const token =
    format === 'xml'
      ? /<!\[CDATA\[|\]\]>|&(#x[0-9a-fA-F]+|#\d+|\w+);|[^]/g
      : /\\u([0-9a-fA-F]{4})|\\([^])|[^]/g;
  let value = '';
  const at: number[] = [];
  for (const m of raw.matchAll(token)) {
    let char = m[0];
    if (format === 'json') {
      if (m[1] !== undefined) char = String.fromCharCode(parseInt(m[1], 16));
      else if (m[2] !== undefined) char = JSON_ESC[m[2]] ?? m[2];
    } else if (char === '<![CDATA[' || char === ']]>') {
      continue;
    } else if (m[1] !== undefined) {
      char = m[1].startsWith('#')
        ? String.fromCodePoint(Number(m[1][1] === 'x' ? `0${m[1].slice(1)}` : m[1].slice(1)))
        : (XML[m[1]] ?? char);
    }
    for (let i = 0; i < char.length; i++) at.push(m.index);
    value += char;
  }
  at.push(raw.length);
  return { value, at };
}
