/**
 * Порт `CSetParser`: жадный поиск самой длинной строки из набора в позиции.
 */
export interface SetMatch {
  length: number;
  match: string;
}

export function parseSet(source: string, pos: number, needles: string[]): SetMatch | null {
  const needleSet = new Set(needles);
  const charSet = new Set(needles.join('').split(''));

  let token = '';
  let length = 0;
  let match: string | null = null;

  for (let p = pos; p < source.length && charSet.has(source[p]); p++) {
    token += source[p];

    // как в PHP: нашли совпадение – продолжаем искать более длинное
    if (needleSet.has(token)) {
      length = p - pos + 1;
      match = token;
    }
  }

  return match === null ? null : { length, match };
}
