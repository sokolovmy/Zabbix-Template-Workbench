/**
 * Порт `CFilterParser`: фильтр формулы вычисляемого айтема
 * `?[tag = "Service:MySQL" and group = "Database servers"]`. Используется
 * только опцией `calculated` в `CQueryParser`; восстановление после ошибок не
 * нужно – при неудаче `CQueryParser` просто не включает фильтр.
 *
 * PHP `break 3` (switch char(1), switch state(2), while(3)) и `break 2`
 * (switch state(1), while(2)) выходят из цикла с `p` на текущем символе.
 */
import type { FilterToken } from '../../../docs/contracts/lang';
import { isSpace, parseQuotedString } from './php';
import { parseSet } from './set';
import {
  parseLldMacro,
  parseLldMacroFunction,
  parseUserMacro,
  parseUserMacroFunction,
} from './macro';

export interface FilterResult {
  length: number;
  match: string;
  tokens: FilterToken[];
}

export interface FilterOptions {
  usermacros?: boolean;
  lldmacros?: boolean;
}

interface Cursor {
  p: number;
}

const STATE_AFTER_OPEN_BRACE = 1;
const STATE_AFTER_LOGICAL_OPERATOR = 2;
const STATE_AFTER_NOT_OPERATOR = 3;
const STATE_AFTER_CLOSE_BRACE = 4;
const STATE_AFTER_PAIR = 5;

export function parseFilter(
  source: string,
  pos: number,
  options: FilterOptions = {},
): FilterResult | null {
  let p = pos;
  if (source.slice(p, p + 2) !== '?[') {
    return null;
  }
  p += 2;

  const tokens: FilterToken[] = [];
  const cursor: Cursor = { p };

  if (!parseFilterExpression(source, cursor, tokens, options)) {
    return null;
  }
  p = cursor.p;

  if (source[p] !== ']') {
    return null;
  }
  p++;

  return {
    length: p - pos,
    match: source.slice(pos, p),
    tokens,
  };
}

function parseFilterExpression(
  source: string,
  cursor: Cursor,
  tokens: FilterToken[],
  options: FilterOptions,
): boolean {
  const logicalOperatorParser = ['and', 'or'];
  const notOperatorParser = ['not'];

  let state = STATE_AFTER_OPEN_BRACE;
  let afterSpace = false;
  let level = 0;
  let p = cursor.p;

  exprLoop: while (p < source.length) {
    const char = source[p];

    if (isSpace(char)) {
      afterSpace = true;
      p++;
      continue;
    }

    switch (state) {
      case STATE_AFTER_OPEN_BRACE:
        switch (char) {
          case '(':
            level++;
            tokens.push({ type: 'open_brace', range: { start: p, end: p + 1 }, match: char });
            break;

          default: {
            const notCursor: Cursor = { p };
            if (parseUsing(source, notCursor, notOperatorParser, tokens, 'operator')) {
              p = notCursor.p;
              state = STATE_AFTER_NOT_OPERATOR;
            } else {
              const pairCursor: Cursor = { p };
              if (parsePair(source, pairCursor, tokens, options)) {
                p = pairCursor.p;
                state = STATE_AFTER_PAIR;
              } else {
                break exprLoop;
              }
            }
          }
        }
        break;

      case STATE_AFTER_LOGICAL_OPERATOR:
        switch (char) {
          case '(':
            level++;
            state = STATE_AFTER_OPEN_BRACE;
            tokens.push({ type: 'open_brace', range: { start: p, end: p + 1 }, match: char });
            break;

          default: {
            if (!afterSpace) {
              break exprLoop;
            }
            const notCursor: Cursor = { p };
            if (parseUsing(source, notCursor, notOperatorParser, tokens, 'operator')) {
              p = notCursor.p;
              state = STATE_AFTER_NOT_OPERATOR;
            } else {
              const pairCursor: Cursor = { p };
              if (parsePair(source, pairCursor, tokens, options)) {
                p = pairCursor.p;
                state = STATE_AFTER_PAIR;
              } else {
                break exprLoop;
              }
            }
          }
        }
        break;

      case STATE_AFTER_CLOSE_BRACE:
        switch (char) {
          case ')':
            if (level === 0) {
              break exprLoop;
            }
            level--;
            tokens.push({ type: 'close_brace', range: { start: p, end: p + 1 }, match: char });
            break;

          default: {
            const opCursor: Cursor = { p };
            if (parseUsing(source, opCursor, logicalOperatorParser, tokens, 'operator')) {
              p = opCursor.p;
              state = STATE_AFTER_LOGICAL_OPERATOR;
            } else {
              break exprLoop;
            }
          }
        }
        break;

      case STATE_AFTER_PAIR:
        switch (char) {
          case ')':
            if (level === 0) {
              break exprLoop;
            }
            level--;
            state = STATE_AFTER_CLOSE_BRACE;
            tokens.push({ type: 'close_brace', range: { start: p, end: p + 1 }, match: char });
            break;

          default:
            if (afterSpace) {
              const opCursor: Cursor = { p };
              if (parseUsing(source, opCursor, logicalOperatorParser, tokens, 'operator')) {
                p = opCursor.p;
                state = STATE_AFTER_LOGICAL_OPERATOR;
                break;
              }
            }
            break exprLoop;
        }
        break;

      case STATE_AFTER_NOT_OPERATOR:
        switch (char) {
          case '(':
            level++;
            state = STATE_AFTER_OPEN_BRACE;
            tokens.push({ type: 'open_brace', range: { start: p, end: p + 1 }, match: char });
            break;

          default: {
            if (!afterSpace) {
              break exprLoop;
            }
            const pairCursor: Cursor = { p };
            if (parsePair(source, pairCursor, tokens, options)) {
              p = pairCursor.p;
              state = STATE_AFTER_PAIR;
            } else {
              break exprLoop;
            }
          }
        }
        break;
    }

    afterSpace = false;
    p++;
  }

  if (tokens.length > 0) {
    // завершающие пробелы входят в выражение
    while (p < source.length && isSpace(source[p])) {
      p++;
    }
  }

  cursor.p = p;
  return tokens.length > 0;
}

function parsePair(
  source: string,
  cursor: Cursor,
  tokens: FilterToken[],
  options: FilterOptions,
): boolean {
  const keywordParser = ['tag', 'group'];
  const binaryOperatorParser = ['=', '<>'];

  let p = cursor.p;
  let keywords = 0;

  const kwCursor: Cursor = { p };
  if (parseUsing(source, kwCursor, keywordParser, tokens, 'keyword')) {
    p = kwCursor.p;
    keywords++;
  } else {
    const constCursor: Cursor = { p };
    if (!parseFilterConstant(source, constCursor, tokens, options)) {
      return false;
    }
    p = constCursor.p;
  }
  p++;

  while (p < source.length && isSpace(source[p])) {
    p++;
  }

  const opCursor: Cursor = { p };
  if (!parseUsing(source, opCursor, binaryOperatorParser, tokens, 'operator')) {
    return false;
  }
  p = opCursor.p;
  p++;

  while (p < source.length && isSpace(source[p])) {
    p++;
  }

  const kw2Cursor: Cursor = { p };
  if (parseUsing(source, kw2Cursor, keywordParser, tokens, 'keyword')) {
    p = kw2Cursor.p;
    keywords++;
  } else {
    const const2Cursor: Cursor = { p };
    if (!parseFilterConstant(source, const2Cursor, tokens, options)) {
      return false;
    }
    p = const2Cursor.p;
  }
  p++;

  if (keywords > 1) {
    return false;
  }

  cursor.p = p - 1;
  return true;
}

function parseFilterConstant(
  source: string,
  cursor: Cursor,
  tokens: FilterToken[],
  options: FilterOptions,
): boolean {
  const p = cursor.p;

  const str = parseQuotedString(source, p);
  if (str !== null) {
    tokens.push({ type: 'string', range: { start: p, end: p + str.length }, match: str.match });
    cursor.p = p + str.length - 1;
    return true;
  }

  if (options.usermacros) {
    const umCursor: Cursor = { p };
    if (parseMacroUsing(source, umCursor, tokens, 'user_macro', 'user')) {
      cursor.p = umCursor.p;
      return true;
    }
  }

  if (options.lldmacros) {
    const ldmCursor: Cursor = { p };
    if (parseMacroUsing(source, ldmCursor, tokens, 'lld_macro', 'lld')) {
      cursor.p = ldmCursor.p;
      return true;
    }
  }

  return false;
}

function parseMacroUsing(
  source: string,
  cursor: Cursor,
  tokens: FilterToken[],
  tokenType: 'user_macro' | 'lld_macro',
  kind: 'user' | 'lld',
): boolean {
  const p = cursor.p;
  const macro =
    kind === 'user'
      ? (parseUserMacro(source, p) ?? parseUserMacroFunction(source, p))
      : (parseLldMacro(source, p) ?? parseLldMacroFunction(source, p));

  if (macro === null) {
    return false;
  }

  tokens.push({ type: tokenType, range: macro.range, match: macro.match });
  cursor.p = macro.range.end - 1;
  return true;
}

/** `parseUsing()`: токен и курсор на последнем символе совпадения. */
function parseUsing(
  source: string,
  cursor: Cursor,
  needles: string[],
  tokens: FilterToken[],
  tokenType: FilterToken['type'],
): boolean {
  const match = parseSet(source, cursor.p, needles);
  if (match === null) {
    return false;
  }

  tokens.push({
    type: tokenType,
    range: { start: cursor.p, end: cursor.p + match.length },
    match: match.match,
  });
  cursor.p += match.length - 1;
  return true;
}
