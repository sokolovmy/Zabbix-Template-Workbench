/**
 * H1: карта экранирования – перевод смещений символов значения поля в
 * смещения текста документа (контракт `docs/contracts/highlight.ts`).
 *
 * Значение YAML-скаляра получается из текста свёрткой строк (plain и quoted:
 * Parser.php – строки-продолжения обрезаются trimPhp, пустые строки дают
 * '\n', остальные склеиваются через ' ') и экранированием (single: `''` →
 * `'`; double: `\xHH`/`\uHHHH`/`\UHHHHHHHH`/`\n`… – как Unescaper.php),
 * либо снятием отступа блока (literal/folded). Парсер P1 отдаёт только
 * границы `valueRange`, поэтому карта строится пересканированием этого
 * диапазона: сканер воспроизводит значение и записывает документальный
 * offset каждого символа. Восстановленное значение обязано совпасть со
 * значением узла – иначе null (потребитель пропускает поле: лучше без
 * подсветки, чем с неверными позициями).
 *
 * Позиции – UTF-16-смещения (как `AstRange`). Символы-разделители свёртки
 * (' ' и '\n' между физическими строками) отображаются на перевод строки
 * документа; символы контента – точно на свой символ в тексте.
 */
import type { AstScalarNode } from '../../../docs/contracts/ast';
import type { ValueOffsets } from '../../../docs/contracts/highlight';

/** Символы, которые trimPhp снимает с краёв строки (в строке возможны ' ' и '\t'). */
const LINE_SPACE = ' \t';

/** Смещения строк документа: начало каждой физической строки + хвост. */
export function computeLineStarts(text: string): number[] {
  const starts: number[] = [];
  let start = 0;
  let i = 0;
  while (i < text.length) {
    const ch = text[i];
    if (ch === '\n') {
      starts.push(start);
      start = i + 1;
      i++;
    } else if (ch === '\r') {
      starts.push(start);
      i++;
      if (i < text.length && text[i] === '\n') i++;
      start = i;
    } else {
      i++;
    }
  }
  starts.push(start);
  return starts;
}

/**
 * Кэш lineStarts по тексту (текст неизменяем – новая строка при правке =
 * новый ключ; как schemaCache в diagnostics). Карта экранирования строится
 * на каждый скаляр – пересчёт строк на каждый вызов недопустим.
 */
const lineStartsCache = new Map<string, number[]>();
const LINE_STARTS_CACHE_MAX = 8;

function getLineStarts(text: string): number[] {
  const cached = lineStartsCache.get(text);
  if (cached !== undefined) return cached;
  const starts = computeLineStarts(text);
  if (lineStartsCache.size >= LINE_STARTS_CACHE_MAX) lineStartsCache.clear();
  lineStartsCache.set(text, starts);
  return starts;
}

/** Индекс строки, содержащей offset (последняя с lineStart <= offset). */
export function lineIndexOf(lineStarts: number[], offset: number): number {
  let lo = 0;
  let hi = lineStarts.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (lineStarts[mid] <= offset) lo = mid;
    else hi = mid - 1;
  }
  return lo;
}

/** Текст физической строки без перевода строки. */
function lineText(text: string, lineStarts: number[], line: number): string {
  const start = lineStarts[line];
  let end = start;
  while (end < text.length && text[end] !== '\n' && text[end] !== '\r') end++;
  return text.slice(start, end);
}

/** Позиция перевода строки, завершающего строку (конец текста – конец). */
function lineBreakPos(text: string, lineStarts: number[], line: number): number {
  return lineStarts[line] + lineText(text, lineStarts, line).length;
}

/** Пустая строка как trimSpaces в парсере: только пробелы (табы – не пустые). */
function isBlankSpaces(line: string): boolean {
  return line === '' || line.replace(/ /g, '') === '';
}

function leadingSpaces(line: string): number {
  let n = 0;
  while (n < line.length && line[n] === ' ') n++;
  return n;
}

interface Folded {
  text: string;
  /** Документальный offset каждого символа `text`. */
  offsets: number[];
}

/**
 * Пересканирование диапазона [start, end) как свёрнутого многострочного
 * значения: первая строка берётся как есть (диапазон начинается с первого
 * символа значения), строки-продолжения обрезаются по краям, пустые строки
 * дают '\n', остальные склеиваются через ' ' (Parser.php parseValueStr).
 * Разделитель ' ' отображается на перевод строки предыдущей строки, '\n'
 * пустой строки – на её перевод строки.
 */
function foldRegion(text: string, start: number, end: number, lineStarts: number[]): Folded | null {
  let out = '';
  const offsets: number[] = [];
  let d = start;
  let partIndex = 0;
  let prevPartEmpty = false;
  let prevBreak = -1;

  while (d < end) {
    // перевод строки внутри диапазона (или конец диапазона)
    let br = d;
    while (br < end && text[br] !== '\n' && text[br] !== '\r') br++;

    // начало контента строки: continuation-строки обрезаются слева (trimPhp)
    let contentBegin = d;
    if (partIndex > 0) {
      while (contentBegin < br && LINE_SPACE.includes(text[contentBegin])) contentBegin++;
    }
    // хвостовые пробелы снимаются, только если строка завершается переводом
    // внутри диапазона; конец диапазона = кавычка/конец значения (хвост – контент)
    let contentEnd = br;
    if (br < end) {
      while (contentEnd > contentBegin && LINE_SPACE.includes(text[contentEnd - 1])) contentEnd--;
    }

    const empty = contentEnd === contentBegin;
    if (partIndex > 0 && !prevPartEmpty && !empty) {
      out += ' ';
      offsets.push(prevBreak < 0 ? br : prevBreak);
    }
    if (empty) {
      out += '\n';
      offsets.push(br);
    } else {
      for (let k = contentBegin; k < contentEnd; k++) {
        out += text[k];
        offsets.push(k);
      }
    }
    prevPartEmpty = empty;
    prevBreak = br;
    partIndex++;

    if (br >= end) break;
    d = br;
    if (text[d] === '\r') d++;
    if (d < end && text[d] === '\n') d++;
    if (d >= end) break;
  }
  if (partIndex === 0) return null;
  return { text: out, offsets };
}

/** ESCAPE_MAP двойных кавычек – порт Unescaper.php (inline.ts). */
const DOUBLE_ESCAPES: Record<string, string> = {
  '0': '\0',
  'a': '\x07',
  'b': '\x08',
  't': '\t',
  '\t': '\t',
  'n': '\n',
  'v': '\x0B',
  'f': '\x0C',
  'r': '\r',
  'e': '\x1B',
  ' ': ' ',
  '"': '"',
  '/': '/',
  '\\': '\\',
  'N': '\u0085',
  '_': '\u00A0',
  'L': '\u2028',
  'P': '\u2029',
};

const HEX_RE = /^[0-9a-fA-F]+$/;

/**
 * Экранирование значения quoted-скаляра с позициями: `''` → `'` (single),
 * `\xHH`/`\uHHHH`/`\UHHHHHHHH`/`\c` → символ (double). Каждый символ
 * значения получает offset начала своей экранированной последовательности
 * (суррогатная пара – offset той же последовательности); `charEnds[k]` –
 * позиция сразу за сырой последовательностью символа k (токен до конца
 * значения покрывает экранирование целиком). Null – неизвестное
 * экранирование (значение не воспроизводится).
 */
function unescapeWithOffsets(
  joined: string,
  joinedOffsets: number[],
  style: 'single' | 'double',
): { value: string; offsets: number[]; charEnds: number[] } | null {
  let value = '';
  const offsets: number[] = [];
  const charEnds: number[] = [];
  let d = 0;
  while (d < joined.length) {
    const ch = joined[d];
    if (style === 'double' && ch === '\\') {
      const c1 = joined[d + 1];
      if (c1 === undefined) return null;
      let len: number;
      let cp: number | null = null;
      if (
        c1 === 'x' &&
        HEX_RE.test(joined.slice(d + 2, d + 4)) &&
        joined.slice(d + 2, d + 4).length === 2
      ) {
        cp = parseInt(joined.slice(d + 2, d + 4), 16);
        len = 4;
      } else if (
        c1 === 'u' &&
        joined.slice(d + 2, d + 6).length === 4 &&
        HEX_RE.test(joined.slice(d + 2, d + 6))
      ) {
        cp = parseInt(joined.slice(d + 2, d + 6), 16);
        len = 6;
      } else if (
        c1 === 'U' &&
        joined.slice(d + 2, d + 10).length === 8 &&
        HEX_RE.test(joined.slice(d + 2, d + 10))
      ) {
        cp = parseInt(joined.slice(d + 2, d + 10), 16) % 0x200000;
        if (cp > 0x10ffff) cp = 0xfffd;
        len = 10;
      } else {
        const mapped = DOUBLE_ESCAPES[c1];
        if (mapped === undefined) return null;
        value += mapped;
        offsets.push(joinedOffsets[d]);
        charEnds.push(joinedOffsets[d + 1] + 1);
        d += 2;
        continue;
      }
      const produced = String.fromCodePoint(cp);
      const end = joinedOffsets[d + len - 1] + 1;
      value += produced;
      offsets.push(joinedOffsets[d]);
      charEnds.push(end);
      if (produced.length === 2) {
        offsets.push(joinedOffsets[d]);
        charEnds.push(end);
      }
      d += len;
      continue;
    }
    if (style === 'single' && ch === "'" && joined[d + 1] === "'") {
      value += "'";
      offsets.push(joinedOffsets[d]);
      charEnds.push(joinedOffsets[d + 1] + 1);
      d += 2;
      continue;
    }
    value += ch;
    offsets.push(joinedOffsets[d]);
    charEnds.push(joinedOffsets[d] + 1);
    d++;
  }
  return { value, offsets, charEnds };
}

/**
 * Строки тела блока (literal/folded) в сырых координатах документа:
 * ведущие пустые строки → '' (как passedBlank), пустые после первой
 * непустой → slice(indent) либо '', непустые → slice(indent) (должны
 * начинаться с indent пробелов – иначе блок там обрывается). Null –
 * непустая строка не начинается с отступа (кандидат не подходит).
 */
function blockBodyLines(
  text: string,
  lineStarts: number[],
  first: number,
  last: number,
  indent: number,
): string[] | null {
  const prefix = ' '.repeat(indent);
  let seenContent = false;
  const body: string[] = [];
  for (let p = first; p <= last; p++) {
    const line = lineText(text, lineStarts, p);
    if (!seenContent) {
      if (isBlankSpaces(line)) {
        body.push('');
        continue;
      }
      seenContent = true;
    }
    if (isBlankSpaces(line)) {
      body.push(line.length > indent ? line.slice(indent) : '');
      continue;
    }
    if (!line.startsWith(prefix)) return null;
    body.push(line.slice(indent));
  }
  return body;
}

/** Кандидаты отступа блока: от отступа первой непустой строки к нулю. */
function indentCandidates(
  text: string,
  lineStarts: number[],
  first: number,
  last: number,
): number[] {
  for (let p = first; p <= last; p++) {
    const line = lineText(text, lineStarts, p);
    if (!isBlankSpaces(line)) {
      const w = leadingSpaces(line);
      const out: number[] = [];
      for (let k = w; k >= 0; k--) out.push(k);
      return out;
    }
  }
  return [0];
}

/** literal: значение – строки тела через '\n' (chomping/trim – только хвост). */
function buildLiteralOffsets(
  text: string,
  node: AstScalarNode,
  value: string,
  lineStarts: number[],
): ValueOffsets | null {
  const vr = node.valueRange;
  if (vr === null) return null;
  const first = lineIndexOf(lineStarts, vr.start);
  let last = first;
  while (last + 1 < lineStarts.length && lineStarts[last + 1] < vr.end) last++;

  const valueLines = value.split('\n');
  for (const indent of indentCandidates(text, lineStarts, first, last)) {
    const body = blockBodyLines(text, lineStarts, first, last, indent);
    if (body === null || valueLines.length > body.length) continue;
    let ok = true;
    for (let i = 0; i < valueLines.length && ok; i++) ok = valueLines[i] === body[i];
    if (!ok) continue;

    const offsets: number[] = [];
    for (let i = 0; i < valueLines.length; i++) {
      const base = lineStarts[first + i] + indent;
      for (let c = 0; c < valueLines[i].length; c++) offsets.push(base + c);
      // '\n' между строками значения – перевод строки физической строки
      if (i < valueLines.length - 1) offsets.push(lineBreakPos(text, lineStarts, first + i));
    }
    const lastLine = valueLines.length - 1;
    if (valueLines[lastLine].length > 0) {
      offsets.push(lineStarts[first + lastLine] + indent + valueLines[lastLine].length);
    } else {
      // значение заканчивается '\n' – сразу за ним (начало последней строки)
      offsets.push(lineStarts[first + lastLine]);
    }
    return offsets;
  }
  return null;
}

/** Свёртка хвоста '\n+' в один '\n' (chomping clip) с отсечением offsets. */
function collapseTrailingNewlines(folded: Folded): Folded {
  let end = folded.text.length;
  while (end > 0 && folded.text[end - 1] === '\n') end--;
  if (end === folded.text.length) return folded;
  // оставшийся '\n' – первый из схлопнутых: его offset и есть offsets[end]
  return {
    text: folded.text.slice(0, end) + '\n',
    offsets: folded.offsets.slice(0, end).concat([folded.offsets[end]]),
  };
}

/** Удаление хвостовых '\n' (chomping strip) с отсечением offsets. */
function stripTrailingNewlines(folded: Folded): Folded {
  let end = folded.text.length;
  while (end > 0 && folded.text[end - 1] === '\n') end--;
  if (end === folded.text.length) return folded;
  return { text: folded.text.slice(0, end), offsets: folded.offsets.slice(0, end) };
}

/**
 * Свёртка folded-блока по правилам Parser.php: пустая строка → '\n';
 * строка с отступом → '\n' + строка; после строки с отступом → '\n';
 * после пустой или первая → строка; иначе → ' ' + строка.
 */
function foldBlock(
  text: string,
  lineStarts: number[],
  first: number,
  indent: number,
  body: string[],
  withSynthetic: boolean,
): Folded {
  let out = '';
  const offsets: number[] = [];
  let prevIndented = false;
  let prevBlank = false;
  const count = body.length + (withSynthetic ? 1 : 0);
  for (let i = 0; i < count; i++) {
    const bl = i < body.length ? body[i] : '';
    // синтетическая строка парсера – на строке предыдущего тела
    const srcLine = first + Math.min(i, body.length - 1);
    const base = lineStarts[srcLine] + indent;
    const brk = lineBreakPos(text, lineStarts, srcLine);
    if (bl === '') {
      out += '\n';
      offsets.push(brk);
      prevIndented = false;
      prevBlank = true;
    } else if (bl[0] === ' ') {
      out += '\n';
      offsets.push(brk);
      for (let c = 0; c < bl.length; c++) {
        out += bl[c];
        offsets.push(base + c);
      }
      prevIndented = true;
      prevBlank = false;
    } else if (prevIndented) {
      out += '\n';
      offsets.push(brk);
      for (let c = 0; c < bl.length; c++) {
        out += bl[c];
        offsets.push(base + c);
      }
      prevIndented = false;
      prevBlank = false;
    } else if (prevBlank || i === 0) {
      for (let c = 0; c < bl.length; c++) {
        out += bl[c];
        offsets.push(base + c);
      }
      prevIndented = false;
      prevBlank = false;
    } else {
      out += ' ';
      offsets.push(brk);
      for (let c = 0; c < bl.length; c++) {
        out += bl[c];
        offsets.push(base + c);
      }
      prevIndented = false;
      prevBlank = false;
    }
  }
  return { text: out, offsets };
}

/** folded: свёртка + три варианта chomping + readerTrim; что совпало – то и карта. */
function buildFoldedOffsets(
  text: string,
  node: AstScalarNode,
  value: string,
  lineStarts: number[],
): ValueOffsets | null {
  const vr = node.valueRange;
  if (vr === null) return null;
  const first = lineIndexOf(lineStarts, vr.start);
  let last = first;
  while (last + 1 < lineStarts.length && lineStarts[last + 1] < vr.end) last++;

  for (const indent of indentCandidates(text, lineStarts, first, last)) {
    const body = blockBodyLines(text, lineStarts, first, last, indent);
    if (body === null) continue;
    for (const withSynthetic of [true, false]) {
      let folded = foldBlock(text, lineStarts, first, indent, body, withSynthetic);
      for (const chomp of ['clip', 'strip', 'keep'] as const) {
        let cur = folded;
        if (chomp === 'clip') cur = collapseTrailingNewlines(cur);
        else if (chomp === 'strip') cur = stripTrailingNewlines(cur);
        if (cur.text.endsWith('\n')) {
          cur = { text: cur.text.slice(0, -1), offsets: cur.offsets.slice(0, -1) };
        }
        if (cur.text === value && cur.offsets.length === value.length) {
          cur.offsets.push(cur.offsets[cur.offsets.length - 1] + 1);
          return cur.offsets;
        }
      }
    }
  }
  return null;
}

/**
 * Карта экранирования значения скаляра: документальный offset каждого
 * символа значения + позиция сразу за последним символом. Null – значение не
 * воспроизводится из `valueRange` (не-string значение, implicit, рассогласование).
 * Формат (X2b): XML – сущности (`&amp;`, `&#dd;`, `&#xhh;`), JSON –
 * экранирование строк (`\n`, `\"`, `\uXXXX`), иначе – YAML (свёртка + кавычки).
 */
export function buildValueOffsets(
  text: string,
  node: AstScalarNode,
  format: 'yaml' | 'xml' | 'json' = 'yaml',
): ValueOffsets | null {
  if (format === 'xml') return buildXmlOffsets(text, node);
  if (format === 'json') return buildJsonOffsets(text, node);
  if (node.implicit || node.valueRange === null) return null;
  if (typeof node.value !== 'string') return null;
  const value = node.value;
  if (value === '') return [node.valueRange.end];

  const lineStarts = getLineStarts(text);
  switch (node.style) {
    case 'plain':
    case 'single':
    case 'double': {
      const scanned = foldRegion(text, node.valueRange.start, node.valueRange.end, lineStarts);
      if (scanned === null) return null;
      let offsets: ValueOffsets;
      let end: number;
      if (node.style === 'plain') {
        if (scanned.text !== value) return null;
        offsets = scanned.offsets;
        end = offsets[offsets.length - 1] + 1;
      } else {
        const un = unescapeWithOffsets(scanned.text, scanned.offsets, node.style);
        if (un === null) return null;
        // readerTrim (CYamlImportReader::trimEmptyLine): один хвостовой '\n'
        let uvalue = un.value;
        let uoffsets = un.offsets;
        let uends = un.charEnds;
        if (uvalue.endsWith('\n')) {
          uvalue = uvalue.slice(0, -1);
          uoffsets = uoffsets.slice(0, -1);
          uends = uends.slice(0, -1);
        }
        if (uvalue !== value) return null;
        offsets = uoffsets;
        end = uends.length > 0 ? uends[uends.length - 1] : node.valueRange.start;
      }
      offsets.push(end);
      return offsets;
    }
    case 'literal':
      return buildLiteralOffsets(text, node, value, lineStarts);
    case 'folded':
      return buildFoldedOffsets(text, node, value, lineStarts);
  }
}

/** Именованные сущности XML. */
const XML_NAMED = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" } as const;

/** Сущность XML → символ (null – неизвестная сущность). */
function decodeXmlEntity(entity: string): string | null {
  const m = /^&(amp|lt|gt|quot|apos|#(\d+)|#[xX]([0-9a-fA-F]+));$/.exec(entity);
  if (!m) return null;
  if (m[2] === undefined && m[3] === undefined) return XML_NAMED[m[1] as keyof typeof XML_NAMED];
  const code = m[2] !== undefined ? Number(m[2]) : parseInt(m[3], 16);
  if (!Number.isInteger(code) || code < 0 || code > 0x10ffff) return null;
  try {
    return String.fromCodePoint(code);
  } catch {
    return null;
  }
}

/** XML: пересканирование `valueRange` с раскрытием сущностей (X2b). */
function buildXmlOffsets(text: string, node: AstScalarNode): ValueOffsets | null {
  if (node.implicit || node.valueRange === null) return null;
  if (typeof node.value !== 'string') return null;
  const value = node.value;
  if (value === '') return [node.valueRange.end];
  const offsets: number[] = [];
  let out = '';
  let d = node.valueRange.start;
  const end = node.valueRange.end;
  while (d < end) {
    if (text[d] === '&') {
      const m = /^&(amp|lt|gt|quot|apos|#\d+|#[xX][0-9a-fA-F]+);/.exec(text.slice(d, end));
      if (m) {
        const decoded = decodeXmlEntity(m[0]);
        if (decoded === null) return null;
        out += decoded;
        offsets.push(d);
        d += m[0].length;
        continue;
      }
    }
    out += text[d];
    offsets.push(d);
    d++;
  }
  if (out !== value || offsets.length !== value.length) return null;
  offsets.push(end);
  return offsets;
}

/** JSON: пересканирование `valueRange` строки со снятием экранирования (X2b). */
function buildJsonOffsets(text: string, node: AstScalarNode): ValueOffsets | null {
  if (node.implicit || node.valueRange === null) return null;
  if (typeof node.value !== 'string') return null;
  const value = node.value;
  if (value === '') return [node.valueRange.end];
  const offsets: number[] = [];
  let out = '';
  let d = node.valueRange.start;
  const end = node.valueRange.end;
  while (d < end) {
    if (text[d] === '\\') {
      const n = text[d + 1];
      let decoded: string;
      let len: number;
      switch (n) {
        case 'n':
          decoded = '\n';
          len = 2;
          break;
        case 't':
          decoded = '\t';
          len = 2;
          break;
        case 'r':
          decoded = '\r';
          len = 2;
          break;
        case 'b':
          decoded = '\b';
          len = 2;
          break;
        case 'f':
          decoded = '\f';
          len = 2;
          break;
        case '"':
        case '\\':
        case '/':
          decoded = n;
          len = 2;
          break;
        case 'u': {
          const hex = text.slice(d + 2, d + 6);
          if (!/^[0-9a-fA-F]{4}$/.test(hex)) return null;
          const code = parseInt(hex, 16);
          decoded = String.fromCharCode(code);
          len = 6;
          break;
        }
        default:
          return null;
      }
      out += decoded;
      offsets.push(d);
      d += len;
      continue;
    }
    out += text[d];
    offsets.push(d);
    d++;
  }
  if (out !== value || offsets.length !== value.length) return null;
  offsets.push(end);
  return offsets;
}
