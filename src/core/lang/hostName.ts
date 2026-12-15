/**
 * Порт `CHostNameParser`: имя хоста/шаблона в запросе `/host/key` и в старом
 * синтаксисе `{host:key.func()}`. Допустимые символы – `ZBX_PREG_HOST_FORMAT`
 * `[0-9a-zA-Z_. -]+`; завершающие пробелы отсекаются.
 */
import { matchAnchored } from './php';
import { parseLldMacro, parseLldMacroFunction } from './macro';

export interface HostNameResult {
  length: number;
  match: string;
  /** Найденные LLD-макросы (опция `lldmacros`). */
  macros: string[];
}

const HOST_FORMAT = String.raw`([0-9a-zA-Z_. -]+)`;

export function parseHostName(
  source: string,
  pos: number,
  options: { lldmacros?: boolean } = {},
): HostNameResult | null {
  if (source[pos] === ' ') {
    return null;
  }

  let p = pos;
  const macros: string[] = [];

  while (p < source.length) {
    const chars = matchAnchored(source, p, HOST_FORMAT);
    if (chars !== null) {
      p += chars.length;
      continue;
    }

    if (options.lldmacros) {
      const lld = parseLldMacro(source, p) ?? parseLldMacroFunction(source, p);
      if (lld !== null) {
        p = lld.range.end;
        macros.push(lld.match);
        continue;
      }
    }

    break;
  }

  if (pos === p) {
    return null;
  }

  while (source[p - 1] === ' ') {
    p--;
  }

  return {
    length: p - pos,
    match: source.slice(pos, p),
    macros,
  };
}
