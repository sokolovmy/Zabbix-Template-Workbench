/**
 * Порт `CExpressionParser` (коммит `zabbix.lock`): выражение триггера и
 * формула вычисляемого айтема нового синтаксиса (с 5.4, ZBXNEXT-6451/6453).
 *
 * Машина состояний повторяет PHP дословно; восстановление после ошибок
 * добавлено поверх: вместо `break 3` (выход из цикла) пишется ошибка с
 * позицией, битый токен пропускается (макрос/строка/вызов функции целиком)
 * и разбор продолжается в том же состоянии. На валидном тексте результат
 * идентичен PHP: `errors` пусто ⇔ `PARSE_SUCCESS`.
 *
 * Отличия на битом тексте (см. docs/handoff/S1.md): токены копятся
 * инкрементально (PHP коммитит только на границах уровня 0), добавляется
 * проверка незакрытых скобок (`unbalanced-level`).
 */
import type {
  ExpressionOptions,
  ExpressionParseResult,
  ExprToken,
  ExprTokenData,
  LangError,
  MathParam,
} from '../../../docs/contracts/lang';
import {
  errorAt,
  errorChunk,
  isSpace,
  parseQuotedString,
  skipBadToken,
  unquoteString,
} from './php';
import { parseSet } from './set';
import { parseNumber } from './number';
import { parseHistFunction } from './histFunction';
import {
  parseLldMacro,
  parseLldMacroFunction,
  parseMacro,
  parseMacroFunction,
  parseUserMacro,
  parseUserMacroFunction,
} from './macro';

const MAX_MATH_FUNCTION_DEPTH = 32;
const DB_MAX_ID = 9223372036854775807n;

const BINARY_OPERATORS = ['<', '>', '<=', '>=', '+', '-', '/', '*', '=', '<>'];
const LOGICAL_OPERATORS = ['and', 'or'];

// Состояния выражения (CExpressionParser).
const S_AFTER_OPEN_BRACE = 1;
const S_AFTER_BINARY_OPERATOR = 2;
const S_AFTER_LOGICAL_OPERATOR = 3;
const S_AFTER_NOT_OPERATOR = 4;
const S_AFTER_UNARY_MINUS = 5;
const S_AFTER_CLOSE_BRACE = 6;
const S_AFTER_CONSTANT = 7;

// Состояния параметров math-функции.
const M_NEW = 1;
const M_END = 2;
const M_END_OF_PARAMS = 3;

interface Cursor {
  p: number;
}

interface ExpressionRun {
  ok: boolean;
  end: number;
  tokens: ExprToken[];
}

export function parseExpression(
  text: string,
  options: ExpressionOptions = {},
): ExpressionParseResult {
  return new ExpressionParser(text, {
    usermacros: options.usermacros ?? false,
    lldmacros: options.lldmacros ?? false,
    collapsedExpression: options.collapsedExpression ?? false,
    calculated: options.calculated ?? false,
    hostMacro: options.hostMacro ?? false,
    hostMacroN: options.hostMacroN ?? false,
    emptyHost: options.emptyHost ?? false,
    escapeBackslashes: options.escapeBackslashes ?? true,
    macrosN: options.macrosN ?? [],
  }).parse();
}

class ExpressionParser {
  private tokens: ExprToken[] = [];
  private errors: LangError[] = [];
  private openBraces: number[] = [];
  private level = 0;
  private committedAny = false;

  constructor(
    private source: string,
    private options: {
      usermacros: boolean;
      lldmacros: boolean;
      collapsedExpression: boolean;
      calculated: boolean;
      hostMacro: boolean;
      hostMacroN: boolean;
      emptyHost: boolean;
      escapeBackslashes: boolean;
      macrosN: string[];
    },
  ) {}

  parse(): ExpressionParseResult {
    this.runExpression(0, 0, true);

    if (this.level !== 0) {
      const pos = this.openBraces[0] ?? 0;
      this.errors.push(
        errorAt(
          'unbalanced-level',
          `incorrect expression starting from "${errorChunk(this.source, pos)}"`,
          pos,
        ),
      );
    }
    if (!this.committedAny && this.errors.length === 0) {
      this.errors.push(
        errorAt('empty', `incorrect expression starting from "${errorChunk(this.source, 0)}"`, 0),
      );
    }

    return {
      tokens: this.tokens,
      range: { start: 0, end: this.source.length },
      errors: this.errors,
    };
  }

  // ------------------------------------------------------------ выражение

  /**
   * Порт `parseExpression()`. `recover: false` – точная семантика PHP для
   * параметров math-функций (остановка на `,`/`)`, коммит на границах уровня
   * 0); `recover: true` – восстановление после ошибок до конца текста.
   */
  private runExpression(startPos: number, depth: number, recover: boolean): ExpressionRun {
    if (depth > MAX_MATH_FUNCTION_DEPTH) {
      return { ok: false, end: startPos, tokens: [] };
    }
    const childDepth = depth + 1;

    const source = this.source;
    const out: ExprToken[] = recover ? this.tokens : [];
    let committed: ExprToken[] = [];
    let endPos = startPos;

    const commit = (p: number): void => {
      if (recover) {
        this.committedAny = true;
      } else {
        committed = [...out];
        endPos = p + 1;
      }
    };

    let state = S_AFTER_OPEN_BRACE;
    let afterSpace = false;
    let p = startPos;
    // уровень скобок локален для вызова (как $level в PHP): рекурсия
    // параметров math-функции не должна портить уровень верхнего уровня
    let level = 0;
    const openBraces: number[] = [];

    exprLoop: while (p < source.length) {
      const char = source[p];

      if (isSpace(char)) {
        afterSpace = true;
        p++;
        continue;
      }

      switch (state) {
        case S_AFTER_OPEN_BRACE:
          switch (char) {
            case '-':
              state = S_AFTER_UNARY_MINUS;
              out.push(operatorToken(p, char));
              break;

            case '(':
              level++;
              openBraces.push(p);
              out.push({ kind: 'open_brace', range: { start: p, end: p + 1 }, match: char });
              break;

            default: {
              const cursor: Cursor = { p };
              if (this.parseNot(cursor, out)) {
                p = cursor.p;
                state = S_AFTER_NOT_OPERATOR;
              } else {
                const constCursor: Cursor = { p };
                if (this.parseConstant(constCursor, childDepth, out)) {
                  p = constCursor.p;
                  state = S_AFTER_CONSTANT;
                  if (level === 0) {
                    commit(p);
                  }
                } else if (!recover) {
                  break exprLoop;
                } else {
                  p = this.recoverAt(p);
                  state = S_AFTER_CONSTANT;
                  afterSpace = false;
                  continue;
                }
              }
            }
          }
          break;

        case S_AFTER_BINARY_OPERATOR:
          switch (char) {
            case '-':
              state = S_AFTER_UNARY_MINUS;
              out.push(operatorToken(p, char));
              break;

            case '(':
              level++;
              openBraces.push(p);
              state = S_AFTER_OPEN_BRACE;
              out.push({ kind: 'open_brace', range: { start: p, end: p + 1 }, match: char });
              break;

            default: {
              const constCursor: Cursor = { p };
              if (this.parseConstant(constCursor, childDepth, out)) {
                p = constCursor.p;
                state = S_AFTER_CONSTANT;
                if (level === 0) {
                  commit(p);
                }
                break;
              }

              const notCursor: Cursor = { p };
              if (afterSpace && this.parseNot(notCursor, out)) {
                p = notCursor.p;
                state = S_AFTER_NOT_OPERATOR;
              } else if (!recover) {
                break exprLoop;
              } else {
                p = this.recoverAt(p);
                state = S_AFTER_CONSTANT;
                afterSpace = false;
                continue;
              }
            }
          }
          break;

        case S_AFTER_LOGICAL_OPERATOR:
          switch (char) {
            case '-':
              if (!afterSpace) {
                if (!recover) {
                  break exprLoop;
                }
                p = this.recoverAt(p);
                state = S_AFTER_CONSTANT;
                afterSpace = false;
                continue;
              }
              state = S_AFTER_UNARY_MINUS;
              out.push(operatorToken(p, char));
              break;

            case '(':
              level++;
              openBraces.push(p);
              state = S_AFTER_OPEN_BRACE;
              out.push({ kind: 'open_brace', range: { start: p, end: p + 1 }, match: char });
              break;

            default: {
              if (!afterSpace) {
                if (!recover) {
                  break exprLoop;
                }
                p = this.recoverAt(p);
                state = S_AFTER_CONSTANT;
                afterSpace = false;
                continue;
              }
              const notCursor: Cursor = { p };
              if (this.parseNot(notCursor, out)) {
                p = notCursor.p;
                state = S_AFTER_NOT_OPERATOR;
              } else {
                const constCursor: Cursor = { p };
                if (this.parseConstant(constCursor, childDepth, out)) {
                  p = constCursor.p;
                  state = S_AFTER_CONSTANT;
                  if (level === 0) {
                    commit(p);
                  }
                } else if (!recover) {
                  break exprLoop;
                } else {
                  p = this.recoverAt(p);
                  state = S_AFTER_CONSTANT;
                  afterSpace = false;
                  continue;
                }
              }
            }
          }
          break;

        case S_AFTER_CLOSE_BRACE:
          switch (char) {
            case ')':
              if (level === 0) {
                if (!recover) {
                  break exprLoop;
                }
                p = this.recoverAt(p);
                state = S_AFTER_CONSTANT;
                afterSpace = false;
                continue;
              }
              level--;
              openBraces.pop();
              out.push({ kind: 'close_brace', range: { start: p, end: p + 1 }, match: char });
              if (level === 0) {
                commit(p);
              }
              break;

            default: {
              const binCursor: Cursor = { p };
              if (this.parseUsing(binCursor, BINARY_OPERATORS, out, 'operator')) {
                p = binCursor.p;
                state = S_AFTER_BINARY_OPERATOR;
                break;
              }
              const logCursor: Cursor = { p };
              if (this.parseUsing(logCursor, LOGICAL_OPERATORS, out, 'operator')) {
                p = logCursor.p;
                state = S_AFTER_LOGICAL_OPERATOR;
                break;
              }
              if (!recover) {
                break exprLoop;
              }
              p = this.recoverAt(p);
              state = S_AFTER_CONSTANT;
              afterSpace = false;
              continue;
            }
          }
          break;

        case S_AFTER_CONSTANT:
          switch (char) {
            case ')':
              if (level === 0) {
                if (!recover) {
                  break exprLoop;
                }
                p = this.recoverAt(p);
                state = S_AFTER_CONSTANT;
                afterSpace = false;
                continue;
              }
              level--;
              openBraces.pop();
              state = S_AFTER_CLOSE_BRACE;
              out.push({ kind: 'close_brace', range: { start: p, end: p + 1 }, match: char });
              if (level === 0) {
                commit(p);
              }
              break;

            default: {
              const binCursor: Cursor = { p };
              if (this.parseUsing(binCursor, BINARY_OPERATORS, out, 'operator')) {
                p = binCursor.p;
                state = S_AFTER_BINARY_OPERATOR;
                break;
              }
              if (afterSpace) {
                const logCursor: Cursor = { p };
                if (this.parseUsing(logCursor, LOGICAL_OPERATORS, out, 'operator')) {
                  p = logCursor.p;
                  state = S_AFTER_LOGICAL_OPERATOR;
                  break;
                }
              }
              if (!recover) {
                break exprLoop;
              }
              p = this.recoverAt(p);
              state = S_AFTER_CONSTANT;
              afterSpace = false;
              continue;
            }
          }
          break;

        case S_AFTER_NOT_OPERATOR:
          switch (char) {
            case '-':
              if (!afterSpace) {
                if (!recover) {
                  break exprLoop;
                }
                p = this.recoverAt(p);
                state = S_AFTER_CONSTANT;
                afterSpace = false;
                continue;
              }
              state = S_AFTER_UNARY_MINUS;
              out.push(operatorToken(p, char));
              break;

            case '(':
              level++;
              openBraces.push(p);
              state = S_AFTER_OPEN_BRACE;
              out.push({ kind: 'open_brace', range: { start: p, end: p + 1 }, match: char });
              break;

            default: {
              if (!afterSpace) {
                if (!recover) {
                  break exprLoop;
                }
                p = this.recoverAt(p);
                state = S_AFTER_CONSTANT;
                afterSpace = false;
                continue;
              }
              const constCursor: Cursor = { p };
              if (this.parseConstant(constCursor, childDepth, out)) {
                p = constCursor.p;
                state = S_AFTER_CONSTANT;
                if (level === 0) {
                  commit(p);
                }
              } else if (!recover) {
                break exprLoop;
              } else {
                p = this.recoverAt(p);
                state = S_AFTER_CONSTANT;
                afterSpace = false;
                continue;
              }
            }
          }
          break;

        case S_AFTER_UNARY_MINUS:
          switch (char) {
            case '(':
              level++;
              openBraces.push(p);
              state = S_AFTER_OPEN_BRACE;
              out.push({ kind: 'open_brace', range: { start: p, end: p + 1 }, match: char });
              break;

            default: {
              const constCursor: Cursor = { p };
              if (this.parseConstant(constCursor, childDepth, out)) {
                p = constCursor.p;
                state = S_AFTER_CONSTANT;
                if (level === 0) {
                  commit(p);
                }
              } else if (!recover) {
                break exprLoop;
              } else {
                p = this.recoverAt(p);
                state = S_AFTER_CONSTANT;
                afterSpace = false;
                continue;
              }
            }
          }
          break;
      }

      afterSpace = false;
      p++;
    }

    if (recover) {
      this.level = level;
      this.openBraces = openBraces;
    }

    return {
      ok: recover ? true : committed.length > 0,
      end: endPos,
      tokens: recover ? out : committed,
    };
  }

  // ------------------------------------------------------------ константы

  /** Порт `parseNot()`: `not` перед пробелом или `(`. */
  private parseNot(cursor: Cursor, out: ExprToken[]): boolean {
    const p = cursor.p;
    if (this.source.slice(p, p + 3) !== 'not') {
      return false;
    }
    const next = this.source[p + 3];
    if (next === undefined || !(isSpace(next) || next === '(')) {
      return false;
    }
    out.push(operatorToken(p, 'not'));
    cursor.p = p + 2;
    return true;
  }

  /** Порт `parseConstant()`: порядок проб – как в PHP. */
  private parseConstant(cursor: Cursor, depth: number, out: ExprToken[]): boolean {
    const p = cursor.p;
    const options = this.options;

    // число
    const number = parseNumber(this.source, p, {
      withMinus: false,
      withSizeSuffix: true,
      withTimeSuffix: true,
    });
    if (number !== null) {
      if (Math.abs(number.value) !== Infinity) {
        const data: ExprTokenData = {
          type: 'number',
          value: number.value,
          suffix: number.suffix,
        };
        out.push({
          kind: 'number',
          range: { start: p, end: p + number.length },
          match: number.match,
          data,
        });
        cursor.p = p + number.length - 1;
        return true;
      }
    }

    // строка
    const str = parseQuotedString(this.source, p);
    if (str !== null) {
      out.push({
        kind: 'string',
        range: { start: p, end: p + str.length },
        match: str.match,
        data: { type: 'string', value: unquoteString(str.match) },
      });
      cursor.p = p + str.length - 1;
      return true;
    }

    // {TRIGGER.VALUE} и {{TRIGGER.VALUE}.func()}
    if (!options.calculated) {
      const macro = parseMacro(this.source, p, { macros: ['{TRIGGER.VALUE}'] });
      if (macro !== null) {
        out.push(macroToken(p, macro));
        cursor.p = p + macro.length - 1;
        return true;
      }
      const macroFn = parseMacroFunction(this.source, p, { macros: ['{TRIGGER.VALUE}'] });
      if (macroFn !== null) {
        out.push(macroToken(p, macroFn));
        cursor.p = p + macroFn.length - 1;
        return true;
      }
    }

    // именованные макросы со ссылкой {HOST.NAME3}, {ITEM.VALUE1}, …
    if (options.macrosN.length > 0) {
      const macroOpts = { macros: options.macrosN, refType: 'numeric' as const };
      const macro = parseMacro(this.source, p, macroOpts);
      if (macro !== null) {
        out.push(macroToken(p, macro));
        cursor.p = p + macro.length - 1;
        return true;
      }
      const macroFn = parseMacroFunction(this.source, p, macroOpts);
      if (macroFn !== null) {
        out.push(macroToken(p, macroFn));
        cursor.p = p + macroFn.length - 1;
        return true;
      }
    }

    // {439} (collapsed) или history-функция
    if (options.collapsedExpression) {
      const id = parseFunctionId(this.source, p);
      if (id !== null) {
        out.push({
          kind: 'functionid_macro',
          range: { start: p, end: p + id.length },
          match: id.match,
          data: { type: 'functionid_macro', id: id.id },
        });
        cursor.p = p + id.length - 1;
        return true;
      }
    } else {
      const hist = parseHistFunction(this.source, p, {
        usermacros: options.usermacros,
        lldmacros: options.lldmacros,
        calculated: options.calculated,
        hostMacro: options.hostMacro,
        hostMacroN: options.hostMacroN,
        emptyHost: options.emptyHost,
        escapeBackslashes: options.escapeBackslashes,
      });
      if (hist !== null) {
        out.push({
          kind: 'hist_function',
          range: { start: p, end: p + hist.length },
          match: hist.match,
          data: { type: 'hist_function', name: hist.function, parameters: hist.parameters },
        });
        cursor.p = p + hist.length - 1;
        return true;
      }
    }

    // math-функция
    if (this.parseMathFunction(cursor, depth, out)) {
      return true;
    }

    // {$MACRO} и {{$MACRO}.func()}
    if (options.usermacros) {
      const userMacro = parseUserMacro(this.source, p);
      if (userMacro !== null) {
        out.push(userMacroToken(userMacro));
        cursor.p = userMacro.range.end - 1;
        return true;
      }
      const userMacroFn = parseUserMacroFunction(this.source, p);
      if (userMacroFn !== null) {
        out.push(userMacroToken(userMacroFn));
        cursor.p = userMacroFn.range.end - 1;
        return true;
      }
    }

    // {#LLD} и {{#LLD}.func()}
    if (options.lldmacros) {
      const lldMacro = parseLldMacro(this.source, p);
      if (lldMacro !== null) {
        out.push(lldMacroToken(lldMacro));
        cursor.p = lldMacro.range.end - 1;
        return true;
      }
      const lldMacroFn = parseLldMacroFunction(this.source, p);
      if (lldMacroFn !== null) {
        out.push(lldMacroToken(lldMacroFn));
        cursor.p = lldMacroFn.range.end - 1;
        return true;
      }
    }

    return false;
  }

  /** Порт `parseMathFunction()`: `name(<выражение>, …)`. */
  private parseMathFunction(cursor: Cursor, depth: number, out: ExprToken[]): boolean {
    const source = this.source;
    const m = /^([a-z0-9_]+)\(/.exec(source.slice(cursor.p));
    if (m === null) {
      return false;
    }

    let p = cursor.p + m[0].length;
    const parameters: MathParam[] = [];
    let state = M_NEW;

    mathLoop: while (p < source.length) {
      switch (state) {
        case M_NEW:
          switch (source[p]) {
            case ' ':
              break;

            case ')':
              if (parameters.length === 0) {
                state = M_END_OF_PARAMS;
                break;
              }
              return false;

            default: {
              const sub = this.runExpression(p, depth, false);
              if (!sub.ok) {
                return false;
              }
              parameters.push({
                range: { start: p, end: sub.end },
                tokens: sub.tokens,
              });
              p = sub.end - 1;
              state = M_END;
            }
          }
          break;

        case M_END:
          switch (source[p]) {
            case ' ':
              break;
            case ')':
              state = M_END_OF_PARAMS;
              break;
            case ',':
              state = M_NEW;
              break;
            default:
              return false;
          }
          break;

        case M_END_OF_PARAMS:
          // PHP `break 2`: выход из цикла, p на текущем символе
          break mathLoop;
      }

      p++;
    }

    if (state !== M_END_OF_PARAMS) {
      return false;
    }

    const start = cursor.p;
    out.push({
      kind: 'math_function',
      range: { start, end: p },
      match: source.slice(start, p),
      data: { type: 'math_function', name: m[1], parameters },
    });
    cursor.p = p - 1;
    return true;
  }

  /** `parseUsing()`: токен из набора и курсор на последнем символе. */
  private parseUsing(
    cursor: Cursor,
    needles: string[],
    out: ExprToken[],
    tokenKind: ExprToken['kind'],
  ): boolean {
    const match = parseSet(this.source, cursor.p, needles);
    if (match === null) {
      return false;
    }
    out.push({
      kind: tokenKind,
      range: { start: cursor.p, end: cursor.p + match.length },
      match: match.match,
      data: { type: 'operator', operator: match.match },
    });
    cursor.p += match.length - 1;
    return true;
  }

  // ------------------------------------------------------- восстановление

  /** Ошибка в позиции + пропуск битого токена; возвращает новую позицию. */
  private recoverAt(p: number): number {
    this.errors.push(
      errorAt(
        'unexpected-token',
        `incorrect expression starting from "${errorChunk(this.source, p)}"`,
        p,
      ),
    );
    return skipBadToken(this.source, p);
  }
}

// ------------------------------------------------------------------ токены

function operatorToken(p: number, match: string): ExprToken {
  return {
    kind: 'operator',
    range: { start: p, end: p + match.length },
    match,
    data: { type: 'operator', operator: match },
  };
}

function macroToken(
  p: number,
  macro: { length: number; match: string; macro: string; reference: number | string | null },
): ExprToken {
  return {
    kind: 'macro',
    range: { start: p, end: p + macro.length },
    match: macro.match,
    data: { type: 'macro', macro: macro.macro, reference: macro.reference },
  };
}

function userMacroToken(macro: {
  range: { start: number; end: number };
  match: string;
  name: string;
  context: string | null;
  regex: string | null;
}): ExprToken {
  return {
    kind: 'user_macro',
    range: macro.range,
    match: macro.match,
    data: { type: 'user_macro', name: macro.name, context: macro.context, regex: macro.regex },
  };
}

function lldMacroToken(macro: {
  range: { start: number; end: number };
  match: string;
  name: string;
}): ExprToken {
  return {
    kind: 'lld_macro',
    range: macro.range,
    match: macro.match,
    data: { type: 'lld_macro', name: macro.name },
  };
}

/** Порт `CFunctionIdParser`: `{439}` – id от 1 до ZBX_DB_MAX_ID. */
function parseFunctionId(
  source: string,
  pos: number,
): { length: number; match: string; id: string } | null {
  let p = pos;
  if (source[p] !== '{') {
    return null;
  }
  p++;

  const start = p;
  while (p < source.length && source[p] >= '0' && source[p] <= '9') {
    p++;
  }
  if (p === start || source[p] !== '}') {
    return null;
  }
  p++;

  const id = source.slice(start, p - 1);
  const value = BigInt(id);
  if (value < 1n || value > DB_MAX_ID) {
    return null;
  }

  return { length: p - pos, match: source.slice(pos, p), id };
}
