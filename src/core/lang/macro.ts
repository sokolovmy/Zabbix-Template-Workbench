/**
 * Порты парсеров макросов (коммит `zabbix.lock`): `CUserMacroParser` (`{$X}`),
 * `CLLDMacroParser` (`{#X}`), их функциональные варианты
 * (`CUserMacroFunctionParser`/`CLLDMacroFunctionParser`) и общий
 * `CMacroParser`/`CMacroFunctionParser` со списком макросов и типом ссылки.
 */
import type { MacroResult, UserMacroOptions } from '../../../docs/contracts/lang';
import { parseFunction10 } from './function10';

/** Символы имени макроса (`isMacroChar` у обоих парсеров). */
function isMacroChar(c: string): boolean {
  return (c >= 'A' && c <= 'Z') || c === '.' || c === '_' || (c >= '0' && c <= '9');
}

/** `unquoteContext`/`unquoteParam`: снять кавычки, убрав пары `\"`. */
function unquote(raw: string): string {
  let unquoted = '';
  for (let p = 1; p < raw.length; p++) {
    if (raw[p] === '\\' && raw[p + 1] === '"') {
      continue;
    }
    unquoted += raw[p];
  }
  return unquoted.slice(0, -1);
}

/** Порт `CUserMacroParser`: `{$X}` и `{$X:контекст}`. */
export function parseUserMacro(
  source: string,
  pos = 0,
  options: UserMacroOptions = {},
): MacroResult | null {
  let p = pos;

  if (source[p] !== '{') {
    return null;
  }
  p++;
  if (source[p] !== '$') {
    return null;
  }
  p++;

  while (p < source.length && isMacroChar(source[p])) {
    p++;
  }
  if (p === pos + 2 || p >= source.length) {
    return null;
  }

  const name = source.slice(pos + 2, p);

  if (source[p] === '}') {
    p++;
    return macroResult(source, 'user', pos, p, name, null, null, null);
  }
  if (source[p] !== ':') {
    return null;
  }
  p++;

  let hasRegex = false;
  if (options.allowRegex) {
    const m = /^\s*regex:/.exec(source.slice(p));
    if (m !== null) {
      hasRegex = true;
      p += m[0].length;
    }
  }

  // Состояния контекста: for(1), switch(2), switch char(3); PHP `break 3`
  // в STATE_END пропускает символ и продолжает, `break 2` – выход из цикла.
  let context = '';
  let contextQuoted = false;
  const STATE_NEW = 0;
  const STATE_END = 1;
  const STATE_UNQUOTED = 2;
  const STATE_QUOTED = 3;
  const STATE_END_OF_MACRO = 4;
  let state = STATE_NEW;

  ctxLoop: for (; p < source.length; p++) {
    const char = source[p];

    switch (state) {
      case STATE_NEW:
        switch (char) {
          case ' ':
            break;
          case '}':
            state = STATE_END_OF_MACRO;
            break;
          case '"':
            context += char;
            contextQuoted = true;
            state = STATE_QUOTED;
            break;
          default:
            context += char;
            contextQuoted = false;
            state = STATE_UNQUOTED;
        }
        break;

      case STATE_QUOTED:
        context += char;
        if (char === '"' && source[p - 1] !== '\\') {
          state = STATE_END;
        }
        break;

      case STATE_UNQUOTED:
        switch (char) {
          case '}':
            state = STATE_END_OF_MACRO;
            break;
          default:
            context += char;
        }
        break;

      case STATE_END:
        switch (char) {
          case ' ':
            break;
          case '}':
            state = STATE_END_OF_MACRO;
            break;
          default:
            // PHP `break 3`: символ пропускается, цикл продолжается
            break;
        }
        break;

      case STATE_END_OF_MACRO:
        // PHP `break 2`: выход из цикла; p остаётся сразу за `}`
        break ctxLoop;
    }
  }

  if (state !== STATE_END_OF_MACRO) {
    return null;
  }

  const regex = hasRegex ? context : null;
  const ctx = hasRegex ? null : context;

  return macroResult(
    source,
    'user',
    pos,
    p,
    name,
    ctx !== null && contextQuoted ? unquote(ctx) : ctx,
    regex !== null && contextQuoted ? unquote(regex) : regex,
    null,
  );
}

/** Порт `CLLDMacroParser`: `{#X}`. */
export function parseLldMacro(source: string, pos = 0): MacroResult | null {
  let p = pos;

  if (source[p] !== '{') {
    return null;
  }
  p++;
  if (source[p] !== '#') {
    return null;
  }
  p++;

  while (p < source.length && isMacroChar(source[p])) {
    p++;
  }
  if (p === pos + 2 || p >= source.length || source[p] !== '}') {
    return null;
  }
  p++;

  return macroResult(source, 'lld', pos, p, source.slice(pos + 2, p - 1), null, null, null);
}

/** Порт `CUserMacroFunctionParser`: `{{$X}.func(…)}`. */
export function parseUserMacroFunction(source: string, pos = 0): MacroResult | null {
  return parseMacroFunctionCore(source, pos, 'user');
}

/** Порт `CLLDMacroFunctionParser`: `{{#X}.func(…)}`. */
export function parseLldMacroFunction(source: string, pos = 0): MacroResult | null {
  return parseMacroFunctionCore(source, pos, 'lld');
}

function parseMacroFunctionCore(
  source: string,
  pos: number,
  kind: 'user' | 'lld',
): MacroResult | null {
  let p = pos;
  if (source[p] !== '{') {
    return null;
  }
  p++;

  const inner = kind === 'user' ? parseUserMacro(source, p) : parseLldMacro(source, p);
  if (inner === null) {
    return null;
  }
  p = inner.range.end;

  if (source[p] !== '.') {
    return null;
  }
  p++;

  const fn = parseFunction10(source, p);
  if (fn === null) {
    return null;
  }
  p += fn.length;

  if (source[p] !== '}') {
    return null;
  }
  p++;

  return macroResult(source, kind, pos, p, inner.name, inner.context, inner.regex, {
    name: fn.name,
    nameRange: { start: p - fn.length, end: p - fn.length + fn.name.length },
    parameters: fn.paramsRaw,
    paramsRange: { start: p - fn.length + fn.name.length, end: p },
  });
}

function macroResult(
  source: string,
  kind: 'user' | 'lld',
  start: number,
  end: number,
  name: string,
  context: string | null,
  regex: string | null,
  fn: MacroResult['function'],
): MacroResult {
  return {
    kind,
    range: { start, end },
    match: source.slice(start, end),
    name,
    context,
    regex,
    function: fn,
  };
}

// ------------------------------------------------------------------ CMacroParser

export type MacroRefType = 'none' | 'numeric' | 'alphanumeric';

export interface MacroParserOptions {
  /** Список макросов (`{TRIGGER.VALUE}`, …) или true – любое имя `[A-Z._]+`. */
  macros?: string[] | true;
  refType?: MacroRefType;
}

export interface MacroParseInfo {
  length: number;
  match: string;
  /** Имя без скобок, например `HOST.HOST`. */
  macro: string;
  reference: number | string | null;
}

/** Длина имени макроса по списку (самое длинное совпадение) или regex. */
function macroNameLength(
  source: string,
  pos: number,
  macros: string[] | true | undefined,
): number | null {
  if (macros === true) {
    const m = /^([A-Z._]+)/.exec(source.slice(pos));
    return m === null ? null : m[0].length;
  }
  if (Array.isArray(macros)) {
    const sorted = [...macros].sort((a, b) => b.length - a.length);
    for (const macro of sorted) {
      const name = macro.slice(1, -1);
      if (source.startsWith(name, pos)) {
        return name.length;
      }
    }
  }
  return null;
}

/** Порт `CMacroParser`: `{MACRO}` со списком имён и типом ссылки. */
export function parseMacro(
  source: string,
  pos: number,
  options: MacroParserOptions = {},
): MacroParseInfo | null {
  let p = pos;
  if (source[p] !== '{') {
    return null;
  }
  p++;

  const macroPos = p;
  const nameLen = macroNameLength(source, macroPos, options.macros);
  if (nameLen === null) {
    return null;
  }
  p += nameLen;

  let reference: number | string | null = null;
  const refType = options.refType ?? 'none';

  if (refType === 'numeric') {
    reference = 0;
    if (p < source.length && source[p] >= '1' && source[p] <= '9') {
      reference = Number(source[p]);
      p++;
    }
  } else if (refType === 'alphanumeric') {
    const m = /^(\.(?:"(?:\\["\\]|[^"\\])*"|[A-Za-z0-9_]+))/.exec(source.slice(p));
    if (m === null) {
      return null;
    }
    const ref = m[1].slice(1);
    reference = ref[0] === '"' ? ref.slice(1, -1).replace(/\\"/g, '"').replace(/\\\\/g, '\\') : ref;
    p += m[1].length;
  }

  if (source[p] !== '}') {
    return null;
  }
  p++;

  return {
    length: p - pos,
    match: source.slice(pos, p),
    macro: source.slice(macroPos, macroPos + nameLen),
    reference,
  };
}

/** Порт `CMacroFunctionParser`: `{MACRO.func(…)}`. */
export function parseMacroFunction(
  source: string,
  pos: number,
  options: MacroParserOptions = {},
): MacroParseInfo | null {
  let p = pos;
  if (source[p] !== '{') {
    return null;
  }
  p++;

  const macro = parseMacro(source, p, options);
  if (macro === null) {
    return null;
  }
  p += macro.length;

  if (source[p] !== '.') {
    return null;
  }
  p++;

  const fn = parseFunction10(source, p);
  if (fn === null) {
    return null;
  }
  p += fn.length;

  if (source[p] !== '}') {
    return null;
  }
  p++;

  return {
    length: p - pos,
    match: source.slice(pos, p),
    macro: macro.macro,
    reference: macro.reference,
  };
}

// ------------------------------------------------------------------ scanMacros

/**
 * Все макросы `{$X}`/`{#X}` (и функциональные варианты) в тексте: на каждой `{`
 * сначала пробуются функциональные варианты (длинное совпадение), затем простые.
 */
export function scanMacros(text: string): MacroResult[] {
  const results: MacroResult[] = [];
  let p = 0;

  while (p < text.length) {
    if (text[p] !== '{') {
      p++;
      continue;
    }

    const found =
      parseUserMacroFunction(text, p) ??
      parseUserMacro(text, p) ??
      parseLldMacroFunction(text, p) ??
      parseLldMacro(text, p);

    if (found !== null) {
      results.push(found);
      p = found.range.end;
    } else {
      p++;
    }
  }

  return results;
}
