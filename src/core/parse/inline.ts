/**
 * Порт Inline.php + Unescaper.php из Symfony YAML v5.1.3
 * (.zabbix/ui/vendor/symfony/yaml, коммит из zabbix.lock) с построением AST.
 * Флаги парсера: 0 (как `Yaml::parse($string)` в CYamlImportReader).
 */
import type {
  AstEntryNode,
  AstMappingNode,
  AstParseError,
  AstRange,
  AstScalarNode,
  AstSequenceNode,
  ScalarStyle,
  ScalarValue,
} from '../../../docs/contracts/ast';

export type FlowValue = AstMappingNode | AstSequenceNode | AstScalarNode;

export interface ParseCtx {
  refs: Map<string, ScalarValue>;
  refsBeingParsed: string[];
  errors: AstParseError[];
  text: string;
  /** Физические строки исходного текста (без переводов строк). */
  lines: string[];
  lineStarts: number[];
  totalLines: number;
}

/** Ошибка синтаксиса inline-уровня; partial – спасённое дерево для EOF-облома. */
export class InlineError extends Error {
  partial: FlowValue | null;
  /** true, когда причина – обрыв текста, допустимо частичное дерево. */
  eof: boolean;
  constructor(message: string, partial: FlowValue | null = null, eof = false) {
    super(message);
    this.partial = partial;
    this.eof = eof;
  }
}

/** Строка inline-контекста с отображением позиций в абсолютные смещения текста. */
export interface Source {
  text: string;
  abs(k: number): number;
}

export function lineSource(text: string, base: number): Source {
  return { text, abs: (k: number) => base + k };
}

/** Объединение строк через "\n" (lexInlineMapping) с позиционной картой. */
export function joinSource(parts: Source[]): Source {
  const text = parts.map((p) => p.text).join('\n');
  const pos: number[] = [];
  for (let s = 0; s < parts.length; s++) {
    const p = parts[s];
    for (let k = 0; k < p.text.length; k++) pos.push(p.abs(k));
    if (s < parts.length - 1) pos.push(p.abs(p.text.length));
  }
  return mapSource(text, pos);
}

/** Склейка строк без разделителя (lexInlineSequence). */
export function concatSource(parts: Source[]): Source {
  const text = parts.map((p) => p.text).join('');
  const pos: number[] = [];
  for (const p of parts) for (let k = 0; k < p.text.length; k++) pos.push(p.abs(k));
  return mapSource(text, pos);
}

function mapSource(text: string, pos: number[]): Source {
  const endAbs = pos.length > 0 ? pos[pos.length - 1] + 1 : 0;
  return { text, abs: (k: number) => (k < pos.length ? pos[k] : endAbs) };
}

export function rangeOf(src: Source, a: number, b: number): AstRange {
  return { start: src.abs(a), end: b > a ? src.abs(b - 1) + 1 : src.abs(a) };
}

export const WS_CHARS = '\0\t\n\r\x0B ';
const PHP_REGEX_WS = ' \t\n\r\x0B\f';

export function trimPhp(s: string): string {
  let a = 0;
  let b = s.length;
  while (a < b && WS_CHARS.includes(s[a])) a++;
  while (b > a && WS_CHARS.includes(s[b - 1])) b--;
  return s.slice(a, b);
}

export function rtrimPhp(s: string): string {
  let b = s.length;
  while (b > 0 && WS_CHARS.includes(s[b - 1])) b--;
  return s.slice(0, b);
}

/** PHP trim($s, ' ') – только пробелы. */
export function trimSpaces(s: string): string {
  let a = 0;
  let b = s.length;
  while (a < b && s[a] === ' ') a++;
  while (b > a && s[b - 1] === ' ') b--;
  return s.slice(a, b);
}

function strspn(s: string, chars: string, from: number): number {
  let k = from;
  while (k < s.length && chars.includes(s[k])) k++;
  return k - from;
}

function strcspn(s: string, chars: string, from: number): number {
  let k = from;
  while (k < s.length && !chars.includes(s[k])) k++;
  return k - from;
}

function escapeRe(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

// ------------------------------------------------------------- числовые утилиты

const INT64_MAX = 9223372036854775807n;

function isAllDigits(s: string): boolean {
  return s.length > 0 && /^[0-9]+$/.test(s);
}

function isNumericPhp(s: string): boolean {
  return /^[-+]?([0-9]+\.?[0-9]*|\.[0-9]+)([eE][-+]?[0-9]+)?$/.test(s);
}

/** PHP (float) $s – ведущая числовая часть, иначе 0. */
export function phpFloatCast(s: string): number {
  const m = /^[-+]?([0-9]+\.?[0-9]*|\.[0-9]+)/.exec(trimPhp(s));
  return m ? Number(m[0]) : 0;
}

/** PHP (int): число, если помещается в int64, иначе строка как в Symfony. */
function strToIntRoundtrip(s: string, digits: string, neg: boolean): number | string {
  let big: bigint;
  try {
    big = BigInt(digits);
  } catch {
    return s;
  }
  if (big > INT64_MAX) return s;
  const cast = neg ? -Number(big) : Number(big);
  // '-0' -> (string)(int) = '0' != '-0' => остаётся строкой
  return cast === 0 && s === '-0' ? s : cast;
}

/** PHP octdec по digits-строке 0-7. */
function octdec(s: string): number {
  let out = 0n;
  for (const c of s) out = out * 8n + BigInt(c.charCodeAt(0) - 48);
  return Number(out);
}

function hexdec(s: string): number {
  let out = 0n;
  for (const c of s) {
    const d = /[0-9]/.test(c) ? c.charCodeAt(0) - 48 : c.toLowerCase().charCodeAt(0) - 97 + 10;
    out = out * 16n + BigInt(d);
  }
  return Number(out);
}

const TS_RE =
  /^(?<year>[0-9][0-9][0-9][0-9])-(?<month>[0-9][0-9]?)-(?<day>[0-9][0-9]?)(?:(?:[Tt]|[ \t]+)(?<hour>[0-9][0-9]?):(?<minute>[0-9][0-9]):(?<second>[0-9][0-9])(?:\.(?<fraction>[0-9]*))?(?:[ \t]*(?:Z|(?<tzSign>[-+])(?<tzHour>[0-9][0-9]?)(?::(?<tzMinute>[0-9][0-9]))?))?)?$/;

/**
 * PHP strtotime($s) в UTC. Валидность по probe 8.6: month 1-12, day 1-31,
 * hour 0-24, minute 0-59, second 0-59; иначе false (Symfony хранит boolean).
 */
function strtotimeEpoch(s: string): number | false {
  const m = TS_RE.exec(s);
  if (!m || !m.groups) return false;
  const g = m.groups;
  const year = Number(g.year);
  const month = Number(g.month);
  const day = Number(g.day);
  if (month < 1 || month > 12 || day < 1 || day > 31) return false;
  let hour = 0;
  let minute = 0;
  let second = 0;
  if (g.hour !== undefined) {
    hour = Number(g.hour);
    minute = Number(g.minute);
    second = Number(g.second);
    if (hour > 24 || minute > 59 || second > 59) return false;
  }
  let tzOffsetSec = 0;
  if (g.tzSign !== undefined) {
    const tzh = Number(g.tzHour);
    const tzm = g.tzMinute !== undefined ? Number(g.tzMinute) : 0;
    if (tzh > 23 || tzm > 59) return false;
    tzOffsetSec = (tzh * 3600 + tzm * 60) * (g.tzSign === '-' ? -1 : 1);
  }
  const ms = Date.UTC(year, month - 1, day, hour, minute, second);
  if (Number.isNaN(ms)) return false;
  return Math.round(ms / 1000) - tzOffsetSec;
}

const HEX_RE = /^0x[0-9a-f_]+$/i;

// ------------------------------------------------------------- unescaper (порт)

const ESCAPE_MAP: Record<string, string> = {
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

function unescapeDoubleQuoted(content: string): string {
  return content.replace(
    /\\(x[0-9a-fA-F]{2}|u[0-9a-fA-F]{4}|U[0-9a-fA-F]{8}|.)/gu,
    (whole, ch: string) => {
      const c = ch[0];
      if (c === 'x' || c === 'u') return String.fromCodePoint(parseInt(ch.slice(1), 16));
      if (c === 'U') {
        let cp = parseInt(ch.slice(1), 16) % 0x200000;
        if (cp > 0x10ffff) cp = 0xfffd;
        return String.fromCodePoint(cp);
      }
      const mapped = ESCAPE_MAP[c];
      if (mapped === undefined) {
        throw new InlineError(`Found unknown escape character "${whole}".`);
      }
      return mapped;
    },
  );
}

function unescapeSingleQuoted(content: string): string {
  return content.split("''").join("'");
}

/**
 * Сканирование кавычки по possessive-правилам Inline::REGEX_QUOTED_STRING.
 * Границы [cs, ce) – контент, [ts, te) – токен с кавычками.
 */
export function scanQuoted(
  text: string,
  i: number,
): { cs: number; ce: number; ts: number; te: number; quote: string } | null {
  const q = text[i];
  const len = text.length;
  if (q === '"') {
    let j = i + 1;
    while (j < len) {
      const c = text[j];
      if (c === '\\') {
        if (j + 1 >= len || text[j + 1] === '\n' || text[j + 1] === '\r') return null;
        j += 2;
      } else if (c === '"') {
        return { cs: i + 1, ce: j, ts: i, te: j + 1, quote: q };
      } else if (c === '\n' || c === '\r') {
        return null;
      } else {
        j++;
      }
    }
    return null;
  }
  if (q === "'") {
    let j = i + 1;
    while (j < len) {
      if (text[j] === "'") {
        if (text[j + 1] === "'") {
          j += 2;
          continue;
        }
        return { cs: i + 1, ce: j, ts: i, te: j + 1, quote: q };
      }
      j++;
    }
    return null;
  }
  return null;
}

// -------------------------------------------------------------- evaluateScalar

const OCTAL_RE = /^(?<sign>[+-])?0o(?<value>[0-7_]+)$/;
const NUM_UNDER_RE = /^[+-]?[0-9][0-9_]*$/;
const FLOAT_REG_RE = /^(-|\+)?[0-9][0-9_]*(\.[0-9_]+)?$/;

export interface Evaluated {
  value: ScalarValue;
  /** true, когда PHP вернул int (не float), – важно для ключей mapping. */
  intLike: boolean;
}

/** Ключи block/flow mapping: PHP допускает только string|int. */
export function evaluateScalarTyped(input: string, ctx: ParseCtx): Evaluated {
  const ev = evalScalarCore(input, ctx);
  return ev;
}

export function evaluateScalar(input: string, ctx: ParseCtx): ScalarValue {
  return evalScalarCore(input, ctx).value;
}

function evalScalarCore(input: string, ctx: ParseCtx): Evaluated {
  const scalar = trimPhp(input);
  const str = (v: ScalarValue): Evaluated => ({ value: v, intLike: false });

  if (scalar[0] === '*') {
    const hashPos = scalar.indexOf('#');
    let end: number;
    if (hashPos === -1) end = scalar.length;
    else {
      const len = hashPos - 2;
      end = len >= 0 ? 1 + len : scalar.length + len;
    }
    const ref = end > 1 ? scalar.slice(1, Math.min(end, scalar.length)) : '';
    if (ref === '') throw new InlineError('A reference must contain at least one character.');
    if (!ctx.refs.has(ref)) {
      if (ctx.refsBeingParsed.includes(ref)) {
        throw new InlineError(
          `Circular reference [${ref}, ${ref}] detected for reference "${ref}".`,
        );
      }
      throw new InlineError(`Reference "${ref}" does not exist.`);
    }
    return str(ctx.refs.get(ref) ?? null);
  }

  const lower = scalar.toLowerCase();
  if (lower === 'null' || scalar === '' || scalar === '~') return { value: null, intLike: false };
  if (lower === 'true') return { value: true, intLike: false };
  if (lower === 'false') return { value: false, intLike: false };

  if (scalar[0] === '!') {
    if (scalar.startsWith('!!str ')) return str(scalar.slice(6));
    if (scalar.startsWith('! ')) return str(scalar.slice(2));
    if (scalar.startsWith('!php/object')) return { value: null, intLike: false };
    if (scalar.startsWith('!php/const')) return { value: null, intLike: false };
    if (scalar.startsWith('!!float ')) return str(phpFloatCast(scalar.slice(8)));
    if (scalar.startsWith('!!binary ')) return str(evaluateBinaryScalar(scalar.slice(9)));
    throw new InlineError(
      `The string "${scalar}" could not be parsed as it uses an unsupported built-in tag.`,
    );
  }

  const om = OCTAL_RE.exec(scalar);
  if (om && om.groups) {
    const value = om.groups.value.split('_').join('');
    const decoded = om.groups.sign === '-' ? -octdec(value) : octdec(value);
    return { value: decoded, intLike: true };
  }

  if (scalar[0] === '+' || scalar[0] === '-' || scalar[0] === '.' || /[0-9]/.test(scalar[0])) {
    let s = scalar;
    if (NUM_UNDER_RE.test(s)) s = s.split('_').join('');
    if (isAllDigits(s)) {
      if (s[0] === '0' && s !== '0')
        return { value: octdec(s.replace(/[^0-7]/g, '')), intLike: true };
      const n = strToIntRoundtrip(s, s, false);
      return typeof n === 'number' ? { value: n, intLike: true } : str(s);
    }
    if (s[0] === '-' && isAllDigits(s.slice(1))) {
      const rest = s.slice(1);
      if (rest[0] === '0' && s !== '-0') {
        return { value: -octdec(rest.replace(/[^0-7]/g, '')), intLike: true };
      }
      const n = strToIntRoundtrip(s, rest, true);
      return typeof n === 'number' ? { value: n, intLike: true } : str(s);
    }
    if (isNumericPhp(s) || HEX_RE.test(s)) {
      s = s.split('_').join('');
      if (s.slice(0, 2) === '0x') return { value: hexdec(s.slice(2)), intLike: true };
      return str(Number(s));
    }
    if (lower === '.inf' || lower === '.nan') return str(Infinity);
    if (lower === '-.inf') return str(-Infinity);
    if (FLOAT_REG_RE.test(s)) return str(Number(s.split('_').join('')));
    if (TS_RE.test(s)) {
      const t = strtotimeEpoch(s);
      if (t === false) return { value: false, intLike: false };
      return { value: t, intLike: true };
    }
  }

  return str(scalar);
}

export function evaluateBinaryScalar(scalar: string): string {
  const data = scalar.split(/\s/).join('');
  if (data.length % 4 !== 0) {
    throw new InlineError(
      `The normalized base64 encoded data (data without whitespace characters) length must be a multiple of four (${data.length} bytes given).`,
    );
  }
  if (!/^[A-Z0-9+/]+={0,2}$/i.test(data)) {
    throw new InlineError(`The base64 encoded data (${data}) contains invalid characters.`);
  }
  return Buffer.from(data, 'base64').toString('latin1');
}

// ---------------------------------------------------------------- parseScalar

export interface RawScalar {
  value: ScalarValue;
  /** true, когда значение – PHP int (валиден как ключ mapping). */
  intLike: boolean;
  style: ScalarStyle;
  /** Контент (координаты text). */
  cs: number;
  ce: number;
  /** Токен целиком. */
  ts: number;
  te: number;
}

export function parseScalarText(
  text: string,
  start: number,
  delimiters: string[] | null,
  evaluate: boolean,
  ctx: ParseCtx,
): { raw: RawScalar; i: number } {
  let raw: RawScalar;
  let i = start;
  if (text[i] === '"' || text[i] === "'") {
    const q = scanQuoted(text, i);
    if (!q) {
      const rest = text.slice(i);
      const eof = !rest.slice(1).includes(text[i]);
      throw new InlineError(`Malformed inline YAML string: "${rest}".`, null, eof);
    }
    const content = text.slice(q.cs, q.ce);
    const value = q.quote === '"' ? unescapeDoubleQuoted(content) : unescapeSingleQuoted(content);
    raw = {
      value,
      intLike: false,
      style: q.quote === '"' ? 'double' : 'single',
      cs: q.cs,
      ce: q.ce,
      ts: q.ts,
      te: q.te,
    };
    i = q.te;
    if (delimiters) {
      const tmp = text.slice(i).replace(/^[ \n]+/, '');
      if (tmp === '') {
        throw new InlineError(
          `Unexpected end of line, expected one of "${delimiters.join('')}".`,
          null,
          true,
        );
      }
      if (!delimiters.includes(tmp[0])) {
        throw new InlineError(`Unexpected characters (${text.slice(i)}).`);
      }
    }
  } else {
    let out: string;
    let cs: number;
    let ce: number;
    if (!delimiters) {
      const begin = i;
      out = text.slice(begin);
      ce = text.length;
      cs = begin;
      i = text.length;
      const cm = /[ \t]+#/.exec(out);
      if (cm) {
        out = out.slice(0, cm.index);
        ce = cs + out.length;
      }
    } else {
      const begin = i;
      const re = new RegExp('^(.*?)(' + delimiters.map(escapeRe).join('|') + ')');
      const m = re.exec(text.slice(begin));
      if (!m) {
        const rest = text.slice(begin);
        const eof = delimiters.every((d) => !rest.includes(d));
        if (!eof) {
          throw new InlineError(`Malformed inline YAML string: "${text}".`, null, false);
        }
        // обрыв на EOF: значение – остаток строки (частичное дерево)
        const lwsm = new RegExp(`^[${PHP_REGEX_WS}]*`).exec(rest)![0].length;
        const trimmedRest = trimPhp(rest);
        const rcs = begin + lwsm;
        const rce = rcs + trimmedRest.length;
        if (trimmedRest && '@`|>%'.includes(trimmedRest[0])) {
          throw new InlineError(
            `The reserved indicator "${trimmedRest[0]}" cannot start a plain scalar; you need to quote the scalar.`,
          );
        }
        const rvalue = evaluate ? evaluateScalar(trimmedRest, ctx) : trimmedRest;
        const rraw: RawScalar = {
          value: rvalue,
          intLike: evaluate && typeof rvalue === 'number' ? true : false,
          style: 'plain',
          cs: rcs,
          ce: rce,
          ts: rcs,
          te: rce,
        };
        return { raw: rraw, i: text.length };
      }
      out = m[1];
      i = begin + out.length;
      const lwsm = new RegExp(`^[${PHP_REGEX_WS}]*`).exec(out)![0].length;
      const trimmed = trimPhp(out);
      cs = begin + lwsm;
      ce = cs + trimmed.length;
      out = trimmed;
    }
    if (out && '@`|>%'.includes(out[0])) {
      throw new InlineError(
        `The reserved indicator "${out[0]}" cannot start a plain scalar; you need to quote the scalar.`,
      );
    }
    const ev = evaluate
      ? evaluateScalarTyped(out, ctx)
      : { value: out as ScalarValue, intLike: false };
    raw = { value: ev.value, intLike: ev.intLike, style: 'plain', cs, ce, ts: cs, te: ce };
  }
  return { raw, i };
}

// ---------------------------------------------------------------- AST конструирование

export function makeScalar(raw: RawScalar, src: Source, implicit = false): AstScalarNode {
  return {
    kind: 'scalar',
    style: raw.style,
    value: raw.value,
    implicit,
    range: rangeOf(src, raw.ts, raw.te),
    valueRange: rangeOf(src, raw.cs, raw.ce),
    keyRange: null,
    parent: null,
  };
}

export function implicitNull(at: number): AstScalarNode {
  return {
    kind: 'scalar',
    style: 'plain',
    value: null,
    implicit: true,
    range: { start: at, end: at },
    valueRange: null,
    keyRange: null,
    parent: null,
  };
}

/** Ключ допустим, если строка или целое число (как PHP array key). */
export function normalizeKey(
  value: ScalarValue,
  intLike: boolean,
): { ok: true; value: string | number } | { ok: false; kind: 'numeric' | 'non-string' } {
  if (typeof value === 'string') return { ok: true, value };
  if (typeof value === 'number' && intLike) return { ok: true, value };
  if (typeof value === 'number') return { ok: false, kind: 'numeric' };
  return { ok: false, kind: 'non-string' };
}

/** PHP-нормализация строкового ключа массива к int. */
export function canonicalIntKey(s: string): string | number {
  return /^(?:0|-?[1-9][0-9]*)$/.test(s) ? Number(s) : s;
}

// -------------------------------------------------------------------- parseTag

/** Порт Inline::parseTag при флагах 0. tag==='' – пустой тег перед [ или {. */
export function parseTagInline(text: string, i: number): { tag: null | ''; i: number } {
  if (text[i] !== '!') return { tag: null, i };
  const tagLength = strcspn(text, ' \t\n[]{},', i + 1);
  const tag = text.slice(i + 1, i + 1 + tagLength);
  let nextOffset = i + tagLength + 1;
  nextOffset += strspn(text, ' ', nextOffset);
  if (
    tag === '' &&
    (nextOffset >= text.length ||
      text[nextOffset] === ']' ||
      text[nextOffset] === '}' ||
      text[nextOffset] === ',')
  ) {
    throw new InlineError(
      'Using the unquoted scalar value "!" is not supported. You must quote it.',
    );
  }
  if (
    tag !== '' &&
    (nextOffset >= text.length || (text[nextOffset] !== '[' && text[nextOffset] !== '{')) &&
    (tag[0] === '!' || tag === 'str' || tag === 'php/const' || tag === 'php/object')
  ) {
    return { tag: null, i };
  }
  i = nextOffset;
  if (tag !== '' && tag[0] === '!') {
    throw new InlineError(`The built-in tag "!${tag}" is not implemented.`);
  }
  if (tag !== '' && i >= text.length) {
    throw new InlineError(`Missing value for tag "${tag}".`, null, true);
  }
  if (tag === '') return { tag: '', i };
  throw new InlineError(
    `Tags support is not enabled. Enable the "Yaml::PARSE_CUSTOM_TAGS" flag to use "!${tag}".`,
  );
}

// -------------------------------------------- flow-коллекции и inline-значения

function withPartial(e: unknown, partial: FlowValue | null): InlineError {
  if (e instanceof InlineError) {
    if (!e.partial) e.partial = partial;
    return e;
  }
  throw e;
}

/** `{a: b, ...}` эвристика из parseSequence (embedded mapping). */
function embeddedMappingHeuristic(src: Source, raw: RawScalar, ctx: ParseCtx): FlowValue | null {
  if (typeof raw.value !== 'string' || raw.style !== 'plain') return null;
  if (!raw.value.includes(': ')) return null;
  const inner = raw.value;
  const text = '{' + inner + '}';
  const pos: number[] = [src.abs(raw.ts)];
  for (let k = 0; k < inner.length; k++) pos.push(src.abs(raw.cs + k));
  pos.push(src.abs(raw.ce - 1));
  const synthetic = mapSource(text, pos);
  try {
    const { node } = flowMapping(synthetic, 0, ctx);
    return node;
  } catch {
    return null;
  }
}

export function flowSequence(
  src: Source,
  start: number,
  ctx: ParseCtx,
): { node: AstSequenceNode; i: number } {
  const text = src.text;
  const len = text.length;
  const items: FlowValue[] = [];
  let i = start + 1;
  while (i < len) {
    if (text[i] === ']') {
      return { node: finishSeq(items, src, start, i + 1), i };
    }
    if (text[i] === ',' || text[i] === ' ') {
      i++;
      continue;
    }
    let tagRes: { tag: null | ''; i: number };
    try {
      tagRes = parseTagInline(text, i);
    } catch (e) {
      throw withPartial(e, items.length ? finishSeq(items, src, start, i) : null);
    }
    i = tagRes.i;
    const evaluate = tagRes.tag === null;
    if (text[i] === '[') {
      const nested = flowSequence(src, i, ctx);
      items.push(nested.node);
      i = nested.i + 1;
    } else if (text[i] === '{') {
      const nested = flowMapping(src, i, ctx);
      items.push(nested.node);
      i = nested.i + 1;
    } else {
      const isQuoted = text[i] === '"' || text[i] === "'";
      let res: { raw: RawScalar; i: number };
      try {
        res = parseScalarText(text, i, [',', ']'], evaluate, ctx);
      } catch (e) {
        throw withPartial(e, items.length ? finishSeq(items, src, start, i) : null);
      }
      const emb = isQuoted ? null : embeddedMappingHeuristic(src, res.raw, ctx);
      items.push(emb ?? makeScalar(res.raw, src));
      i = res.i;
    }
  }
  throw new InlineError(
    `Malformed inline YAML string: "${text}".`,
    items.length ? finishSeq(items, src, start, len) : null,
    true,
  );
}

function finishSeq(items: FlowValue[], src: Source, a: number, b: number): AstSequenceNode {
  const node: AstSequenceNode = {
    kind: 'sequence',
    style: 'flow',
    items,
    range: rangeOf(src, a, b),
    valueRange: null,
    keyRange: null,
    parent: null,
  };
  for (const it of items) it.parent = node;
  return node;
}

export function flowMapping(
  src: Source,
  start: number,
  ctx: ParseCtx,
): { node: AstMappingNode; i: number } {
  const text = src.text;
  const len = text.length;
  const entries: AstEntryNode[] = [];
  const issetKeys = new Set<string | number>();
  let allowOverwrite = false;
  let i = start + 1;
  outer: while (i < len) {
    switch (text[i]) {
      case ' ':
      case ',':
      case '\n':
        i++;
        continue outer;
      case '}':
        return { node: finishMap(entries, src, start, i + 1), i };
    }
    const keyStart = i;
    const isKeyQuoted = text[i] === '"' || text[i] === "'";
    let keyRes: { raw: RawScalar; i: number };
    try {
      keyRes = parseScalarText(text, i, [':', ' '], false, ctx);
    } catch (e) {
      throw withPartial(e, entries.length ? finishMap(entries, src, start, i) : null);
    }
    if (keyStart === keyRes.i) {
      throw new InlineError('Missing mapping key.');
    }
    i = keyRes.i;
    const keyText = typeof keyRes.raw.value === 'string' ? keyRes.raw.value : '';
    if (keyText === '!php/const') {
      throw new InlineError('The built-in tag "!php/const" is not implemented.');
    }
    const colon = text.indexOf(':', i);
    if (colon === -1) break;
    if (!isKeyQuoted) {
      let ev: Evaluated;
      try {
        ev = evaluateScalarTyped(keyText, ctx);
      } catch (e) {
        throw withPartial(e, entries.length ? finishMap(entries, src, start, i) : null);
      }
      if (keyText !== '' && normalizeKey(ev.value, ev.intLike).ok === false) {
        throw new InlineError(
          'Implicit casting of incompatible mapping keys to strings is not supported. Quote your evaluable mapping keys instead.',
        );
      }
      keyRes.raw.value = ev.value;
    }
    if (
      !isKeyQuoted &&
      (colon + 1 >= text.length ||
        (text[colon + 1] !== ' ' &&
          text[colon + 1] !== ',' &&
          text[colon + 1] !== '[' &&
          text[colon + 1] !== ']' &&
          text[colon + 1] !== '{' &&
          text[colon + 1] !== '}' &&
          text[colon + 1] !== '\n'))
    ) {
      throw new InlineError(
        'Colons must be followed by a space or an indication character (i.e. " ", ",", "[", "]", "{", "}").',
      );
    }
    if (keyText === '<<') allowOverwrite = true;
    const dataKey = canonicalKey(keyRes.raw.value);
    i = colon;
    let valueEnd = colon + 1;
    let valNode: FlowValue | null = null;
    inner: while (i < len) {
      if (text[i] === ':' || text[i] === ' ' || text[i] === '\n') {
        i++;
        continue inner;
      }
      let tagRes: { tag: null | ''; i: number };
      try {
        tagRes = parseTagInline(text, i);
      } catch (e) {
        throw withPartial(e, entries.length ? finishMap(entries, src, start, i) : null);
      }
      i = tagRes.i;
      const evaluate = tagRes.tag === null;
      if (text[i] === '[') {
        const nested = flowSequence(src, i, ctx);
        valNode = nested.node;
        i = nested.i + 1;
      } else if (text[i] === '{') {
        const nested = flowMapping(src, i, ctx);
        valNode = nested.node;
        i = nested.i + 1;
      } else {
        let res: { raw: RawScalar; i: number };
        try {
          res = parseScalarText(text, i, [',', '}', '\n'], evaluate, ctx);
        } catch (e) {
          throw withPartial(e, entries.length ? finishMap(entries, src, start, i) : null);
        }
        valNode = makeScalar(res.raw, src);
        i = res.i;
      }
      valueEnd = valNode.range.end;
      if (!allowOverwrite && issetKeys.has(dataKey)) {
        throw new InlineError(`Duplicate key "${keyText}" detected.`);
      }
      if (valNode.kind === 'scalar' && valNode.value !== null) issetKeys.add(dataKey);
      entries.push(makeEntry(keyRes.raw, valNode, src, keyStart, valueEnd, 'flow'));
      continue outer;
    }
  }
  throw new InlineError(
    `Malformed inline YAML string: "${text}".`,
    entries.length ? finishMap(entries, src, start, len) : null,
    true,
  );
}

function canonicalKey(value: ScalarValue): string | number {
  if (typeof value === 'number') return value;
  if (typeof value === 'string') return canonicalIntKey(value);
  if (typeof value === 'boolean') return value ? 1 : 0;
  return '';
}

export function makeEntry(
  keyRaw: RawScalar,
  value: FlowValue | null,
  src: Source,
  keyStart: number,
  valueEnd: number,
  style: 'block' | 'flow',
): AstEntryNode {
  const keyNode = makeScalar(keyRaw, src);
  const valueNode: FlowValue = value ?? implicitNull(valueEnd);
  const node: AstEntryNode = {
    kind: 'entry',
    style,
    key: keyNode,
    value: valueNode,
    range: { start: src.abs(keyStart), end: Math.max(valueNode.range.end, src.abs(keyStart) + 1) },
    keyRange: keyNode.range,
    valueRange: value ? value.range : null,
    parent: null,
  };
  keyNode.parent = node;
  valueNode.parent = node;
  return node;
}

function finishMap(entries: AstEntryNode[], src: Source, a: number, b: number): AstMappingNode {
  const node: AstMappingNode = {
    kind: 'mapping',
    style: 'flow',
    entries,
    range: rangeOf(src, a, b),
    valueRange: null,
    keyRange: null,
    parent: null,
  };
  for (const e of entries) e.parent = node;
  return node;
}

/** Порт Inline::parse($value, 0, $refs). */
export function parseInlineValue(src: Source, ctx: ParseCtx): FlowValue {
  const text = src.text;
  let left = 0;
  while (left < text.length && WS_CHARS.includes(text[left])) left++;
  let right = text.length;
  while (right > left && WS_CHARS.includes(text[right - 1])) right--;
  if (left >= right) {
    const raw: RawScalar = {
      value: '',
      intLike: false,
      style: 'plain',
      cs: left,
      ce: left,
      ts: left,
      te: left,
    };
    return makeScalar(raw, src);
  }
  const region = text.slice(left, right);
  const inner: Source = { text: region, abs: (k: number) => src.abs(left + k) };
  const tagRes = parseTagInline(region, 0);
  let i = tagRes.i;
  const evaluate = tagRes.tag === null;
  let result: FlowValue;
  if (region[i] === '[') {
    const r = flowSequence(inner, i, ctx);
    result = r.node;
    i = r.i + 1;
  } else if (region[i] === '{') {
    const r = flowMapping(inner, i, ctx);
    result = r.node;
    i = r.i + 1;
  } else {
    let r: { raw: RawScalar; i: number };
    try {
      r = parseScalarText(region, i, null, evaluate, ctx);
    } catch (e) {
      if (
        e instanceof InlineError &&
        e.eof &&
        !e.partial &&
        (region[i] === '"' || region[i] === "'")
      ) {
        const quote = region[i];
        const rawS: RawScalar = {
          value: region.slice(i + 1, right),
          intLike: false,
          style: quote === '"' ? 'double' : 'single',
          cs: i + 1,
          ce: right,
          ts: i,
          te: right,
        };
        throw new InlineError(e.message, makeScalar(rawS, inner), true);
      }
      throw e;
    }
    result = makeScalar(r.raw, inner);
    i = r.i;
  }
  const rest = region.slice(i);
  const stripped = rest.replace(new RegExp(`^[${PHP_REGEX_WS}]+#[^\\n]*$`), '');
  if (stripped !== '') {
    throw new InlineError(`Unexpected characters near "${rest}".`);
  }
  return result;
}
