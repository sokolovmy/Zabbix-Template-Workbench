/**
 * Порт `C10TriggerExpression` (коммит `zabbix.lock`): выражение триггера и
 * формула вычисляемого айтема старого синтаксиса (≤5.2):
 * `{Zabbix server:agent.ping.last(0)}=1 and {TRIGGER.VALUE}={$TRIGGER.VALUE}`.
 *
 * Машина состояний повторяет PHP дословно (включая `CSetParser(['not'])` без
 * проверки следующего символа и пропуск символов в состоянии STATE_END);
 * восстановление после ошибок – как в `expression.ts`: ошибка с позицией,
 * пропуск битого токена, продолжение в том же состоянии. Финальные проверки
 * PHP (уровень скобок, состояние, необразбранный хвост) собраны в `errors`.
 */
import type {
  LangError,
  LegacyExpressionOptions,
  LegacyExpressionParseResult,
  LegacyToken,
  LegacyTokenData,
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
import { parseFunction10 } from './function10';
import { parseItemKeyAt } from './itemKey';
import { parseHostName } from './hostName';
import { parseLldMacro, parseLldMacroFunction, parseMacro, parseUserMacro } from './macro';

const BINARY_OPERATORS = ['<', '>', '<=', '>=', '+', '-', '/', '*', '=', '<>'];
const LOGICAL_OPERATORS = ['and', 'or'];
const NOT_OPERATOR = ['not'];

// Состояния (C10TriggerExpression).
const S_AFTER_OPEN_BRACE = 1;
const S_AFTER_BINARY_OPERATOR = 2;
const S_AFTER_LOGICAL_OPERATOR = 3;
const S_AFTER_NOT_OPERATOR = 4;
const S_AFTER_MINUS_OPERATOR = 5;
const S_AFTER_CLOSE_BRACE = 6;
const S_AFTER_CONSTANT = 7;

interface Cursor {
  p: number;
}

interface ResolvedOptions {
  lldmacros: boolean;
  allowFuncOnly: boolean;
  collapsedExpression: boolean;
  calculated: boolean;
  hostMacro: string[];
}

export function parseLegacyExpression(
  text: string,
  options: LegacyExpressionOptions = {},
): LegacyExpressionParseResult {
  return new LegacyParser(text, {
    lldmacros: options.lldmacros ?? true,
    allowFuncOnly: options.allowFuncOnly ?? false,
    collapsedExpression: options.collapsedExpression ?? false,
    calculated: options.calculated ?? false,
    hostMacro: options.hostMacro ?? [],
  }).parse();
}

class LegacyParser {
  private tokens: LegacyToken[] = [];
  private errors: LangError[] = [];
  private openBraces: number[] = [];
  private level = 0;
  private state = S_AFTER_OPEN_BRACE;

  constructor(
    private source: string,
    private options: ResolvedOptions,
  ) {}

  parse(): LegacyExpressionParseResult {
    this.run();

    // Финальные проверки PHP: pos==0, уровень, состояние, хвост.
    if (this.source.length === 0) {
      this.errors.push(this.emptyError());
    } else if (this.level !== 0) {
      const pos = this.openBraces[0] ?? 0;
      this.errors.push(this.errorAt(pos, 'unbalanced-level'));
    } else if (
      this.state !== S_AFTER_CLOSE_BRACE &&
      this.state !== S_AFTER_CONSTANT &&
      this.errors.length === 0
    ) {
      this.errors.push(this.errorAt(this.source.length, 'unexpected-end'));
    }

    return {
      tokens: this.tokens,
      range: { start: 0, end: this.source.length },
      errors: this.errors,
    };
  }

  private emptyError(): LangError {
    return errorAt(
      'empty',
      this.options.calculated
        ? 'incorrect calculated item formula'
        : 'Incorrect trigger expression.',
      0,
    );
  }

  /** Сообщение в формате PHP: «…starting from "…"» от позиции pos-1. */
  private errorAt(pos: number, code: LangError['code']): LangError {
    const chunkPos = pos === 0 ? 0 : pos - 1;
    const chunk = errorChunk(this.source, chunkPos);
    const message = this.options.calculated
      ? `incorrect calculated item formula starting from "${chunk}"`
      : `Incorrect trigger expression. Check expression part starting from "${chunk}".`;
    return errorAt(code, message, pos);
  }

  // ------------------------------------------------------------ выражение

  private run(): void {
    const source = this.source;
    let afterSpace = false;
    let p = 0;

    exprLoop: while (p < source.length) {
      const char = source[p];

      if (isSpace(char)) {
        afterSpace = true;
        p++;
        continue;
      }

      switch (this.state) {
        case S_AFTER_OPEN_BRACE:
          switch (char) {
            case '-':
              this.state = S_AFTER_MINUS_OPERATOR;
              this.tokens.push(operatorToken(p, char));
              break;

            case '(':
              this.level++;
              this.openBraces.push(p);
              this.tokens.push({
                kind: 'open_brace',
                range: { start: p, end: p + 1 },
                match: char,
              });
              break;

            default: {
              const notCursor: Cursor = { p };
              if (this.parseUsing(notCursor, NOT_OPERATOR)) {
                p = notCursor.p;
                this.state = S_AFTER_NOT_OPERATOR;
              } else {
                const constCursor: Cursor = { p };
                if (this.parseConstant(constCursor)) {
                  p = constCursor.p;
                  this.state = S_AFTER_CONSTANT;
                } else {
                  this.recover(p);
                  p = skipBadToken(source, p);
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
              this.state = S_AFTER_MINUS_OPERATOR;
              this.tokens.push(operatorToken(p, char));
              break;

            case '(':
              this.level++;
              this.openBraces.push(p);
              this.state = S_AFTER_OPEN_BRACE;
              this.tokens.push({
                kind: 'open_brace',
                range: { start: p, end: p + 1 },
                match: char,
              });
              break;

            default: {
              const constCursor: Cursor = { p };
              if (this.parseConstant(constCursor)) {
                p = constCursor.p;
                this.state = S_AFTER_CONSTANT;
                break;
              }
              if (!afterSpace) {
                this.recover(p);
                p = skipBadToken(source, p);
                afterSpace = false;
                continue;
              }
              const notCursor: Cursor = { p };
              if (this.parseUsing(notCursor, NOT_OPERATOR)) {
                p = notCursor.p;
                this.state = S_AFTER_NOT_OPERATOR;
              } else {
                this.recover(p);
                p = skipBadToken(source, p);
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
                this.recover(p);
                p = skipBadToken(source, p);
                afterSpace = false;
                continue;
              }
              this.tokens.push(operatorToken(p, char));
              this.state = S_AFTER_MINUS_OPERATOR;
              break;

            case '(':
              this.tokens.push({
                kind: 'open_brace',
                range: { start: p, end: p + 1 },
                match: char,
              });
              this.state = S_AFTER_OPEN_BRACE;
              this.level++;
              this.openBraces.push(p);
              break;

            default: {
              if (!afterSpace) {
                this.recover(p);
                p = skipBadToken(source, p);
                afterSpace = false;
                continue;
              }
              const notCursor: Cursor = { p };
              if (this.parseUsing(notCursor, NOT_OPERATOR)) {
                p = notCursor.p;
                this.state = S_AFTER_NOT_OPERATOR;
              } else {
                const constCursor: Cursor = { p };
                if (this.parseConstant(constCursor)) {
                  p = constCursor.p;
                  this.state = S_AFTER_CONSTANT;
                } else {
                  this.recover(p);
                  p = skipBadToken(source, p);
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
              if (this.level === 0) {
                this.recover(p);
                p = skipBadToken(source, p);
                afterSpace = false;
                continue;
              }
              this.level--;
              this.openBraces.pop();
              this.tokens.push({
                kind: 'close_brace',
                range: { start: p, end: p + 1 },
                match: char,
              });
              break;

            default: {
              const binCursor: Cursor = { p };
              if (this.parseUsing(binCursor, BINARY_OPERATORS)) {
                p = binCursor.p;
                this.state = S_AFTER_BINARY_OPERATOR;
                break;
              }
              const logCursor: Cursor = { p };
              if (this.parseUsing(logCursor, LOGICAL_OPERATORS)) {
                p = logCursor.p;
                this.state = S_AFTER_LOGICAL_OPERATOR;
                break;
              }
              this.recover(p);
              p = skipBadToken(source, p);
              afterSpace = false;
              continue;
            }
          }
          break;

        case S_AFTER_CONSTANT:
          switch (char) {
            case ')':
              if (this.level === 0) {
                this.recover(p);
                p = skipBadToken(source, p);
                afterSpace = false;
                continue;
              }
              this.level--;
              this.openBraces.pop();
              this.state = S_AFTER_CLOSE_BRACE;
              this.tokens.push({
                kind: 'close_brace',
                range: { start: p, end: p + 1 },
                match: char,
              });
              break;

            default: {
              const binCursor: Cursor = { p };
              if (this.parseUsing(binCursor, BINARY_OPERATORS)) {
                p = binCursor.p;
                this.state = S_AFTER_BINARY_OPERATOR;
                break;
              }
              if (!afterSpace) {
                this.recover(p);
                p = skipBadToken(source, p);
                afterSpace = false;
                continue;
              }
              const logCursor: Cursor = { p };
              if (this.parseUsing(logCursor, LOGICAL_OPERATORS)) {
                p = logCursor.p;
                this.state = S_AFTER_LOGICAL_OPERATOR;
              } else {
                this.recover(p);
                p = skipBadToken(source, p);
                afterSpace = false;
                continue;
              }
            }
          }
          break;

        case S_AFTER_NOT_OPERATOR:
          switch (char) {
            case '-':
              if (!afterSpace) {
                this.recover(p);
                p = skipBadToken(source, p);
                afterSpace = false;
                continue;
              }
              this.tokens.push(operatorToken(p, char));
              this.state = S_AFTER_MINUS_OPERATOR;
              break;

            case '(':
              this.tokens.push({
                kind: 'open_brace',
                range: { start: p, end: p + 1 },
                match: char,
              });
              this.state = S_AFTER_OPEN_BRACE;
              this.level++;
              this.openBraces.push(p);
              break;

            default: {
              if (!afterSpace) {
                this.recover(p);
                p = skipBadToken(source, p);
                afterSpace = false;
                continue;
              }
              const constCursor: Cursor = { p };
              if (this.parseConstant(constCursor)) {
                p = constCursor.p;
                this.state = S_AFTER_CONSTANT;
              } else {
                this.recover(p);
                p = skipBadToken(source, p);
                afterSpace = false;
                continue;
              }
            }
          }
          break;

        case S_AFTER_MINUS_OPERATOR:
          switch (char) {
            case '(':
              this.tokens.push({
                kind: 'open_brace',
                range: { start: p, end: p + 1 },
                match: char,
              });
              this.state = S_AFTER_OPEN_BRACE;
              this.level++;
              this.openBraces.push(p);
              break;

            default: {
              const constCursor: Cursor = { p };
              if (this.parseConstant(constCursor)) {
                p = constCursor.p;
                this.state = S_AFTER_CONSTANT;
              } else {
                this.recover(p);
                p = skipBadToken(source, p);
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
  }

  /** Ошибка в позиции + ресинхронизация на ожидание константы. */
  private recover(p: number): void {
    this.errors.push(this.errorAt(p, 'unexpected-token'));
    this.state = S_AFTER_CONSTANT;
  }

  // ------------------------------------------------------------ константы

  /** Порт `parseConstant()`. */
  private parseConstant(cursor: Cursor): boolean {
    const p = cursor.p;

    // число
    const number = parseNumber(this.source, p, {
      withMinus: false,
      withSizeSuffix: true,
      withTimeSuffix: true,
    });
    if (number !== null && Math.abs(number.value) !== Infinity) {
      this.tokens.push({
        kind: 'number',
        range: { start: p, end: p + number.length },
        match: number.match,
        data: { type: 'number', value: number.value, suffix: number.suffix },
      });
      cursor.p = p + number.length - 1;
      return true;
    }

    // строка
    const str = parseQuotedString(this.source, p);
    if (str !== null) {
      this.tokens.push({
        kind: 'string',
        range: { start: p, end: p + str.length },
        match: str.match,
        data: { type: 'string', value: unquoteString(str.match) },
      });
      cursor.p = p + str.length - 1;
      return true;
    }

    // {$MACRO}
    const userMacro = parseUserMacro(this.source, p);
    if (userMacro !== null) {
      this.tokens.push({
        kind: 'user_macro',
        range: userMacro.range,
        match: userMacro.match,
        data: {
          type: 'user_macro',
          name: userMacro.name,
          context: userMacro.context,
          regex: userMacro.regex,
        },
      });
      cursor.p = userMacro.range.end - 1;
      return true;
    }

    if (this.options.calculated) {
      // функция формулы: last(host:key)
      const fn = parseFunction10(this.source, p);
      if (fn !== null) {
        this.tokens.push({
          kind: 'function',
          range: { start: p, end: p + fn.length },
          match: fn.match,
          data: {
            type: 'function',
            functionName: fn.name,
            functionRange: { start: p, end: p + fn.name.length },
            parameters: fn.paramsRaw,
          },
        });
        cursor.p = p + fn.length - 1;
        return true;
      }
    } else {
      // {host:key.func()} или {439}, затем {TRIGGER.VALUE}
      if (this.options.collapsedExpression) {
        const id = parseFunctionId(this.source, p);
        if (id !== null) {
          this.tokens.push({
            kind: 'functionid_macro',
            range: { start: p, end: p + id.length },
            match: id.match,
            data: { type: 'functionid_macro', id: id.id },
          });
          cursor.p = p + id.length - 1;
          return true;
        }
      } else {
        const macro = this.parseFunctionMacro(p);
        if (macro !== null) {
          this.tokens.push(macro);
          cursor.p = macro.range.end - 1;
          return true;
        }
      }

      const triggerValue = parseMacro(this.source, p, { macros: ['{TRIGGER.VALUE}'] });
      if (triggerValue !== null) {
        this.tokens.push({
          kind: 'macro',
          range: { start: p, end: p + triggerValue.length },
          match: triggerValue.match,
          data: { type: 'macro', macro: triggerValue.macro, reference: triggerValue.reference },
        });
        cursor.p = p + triggerValue.length - 1;
        return true;
      }
    }

    // {#LLD} и {{#LLD}.func()}
    if (this.options.lldmacros) {
      const lldMacro = parseLldMacro(this.source, p);
      if (lldMacro !== null) {
        this.tokens.push({
          kind: 'lld_macro',
          range: lldMacro.range,
          match: lldMacro.match,
          data: { type: 'lld_macro', name: lldMacro.name },
        });
        cursor.p = lldMacro.range.end - 1;
        return true;
      }
      const lldMacroFn = parseLldMacroFunction(this.source, p);
      if (lldMacroFn !== null) {
        this.tokens.push({
          kind: 'lld_macro',
          range: lldMacroFn.range,
          match: lldMacroFn.match,
          data: { type: 'lld_macro', name: lldMacroFn.name },
        });
        cursor.p = lldMacroFn.range.end - 1;
        return true;
      }
    }

    // {func(param)} без host:key
    if (this.options.allowFuncOnly) {
      const funcOnly = this.parseFunctionOnly(p);
      if (funcOnly !== null) {
        this.tokens.push(funcOnly);
        cursor.p = funcOnly.range.end - 1;
        return true;
      }
    }

    return false;
  }

  /**
   * Порт `parseSimpleMacro()` + `C10FunctionMacroParser`: `{host:key.func()}`.
   * Функция переразбирается `C10FunctionParser` – здесь тот же результат
   * напрямую из `parseFunction10`.
   */
  private parseFunctionMacro(p: number): LegacyToken | null {
    const source = this.source;
    let q = p;
    if (source[q] !== '{') {
      return null;
    }
    q++;

    // хост: макрос из опции hostMacro или имя хоста
    let host = '';
    let hostRange: { start: number; end: number } | null = null;
    if (this.options.hostMacro.length > 0) {
      const hostMacro = parseSet(source, q, this.options.hostMacro);
      if (hostMacro !== null) {
        hostRange = { start: q, end: q + hostMacro.length };
        host = hostMacro.match;
        q += hostMacro.length;
      }
    }
    if (hostRange === null) {
      const hostName = parseHostName(source, q);
      if (hostName === null) {
        return null;
      }
      hostRange = { start: q, end: q + hostName.length };
      host = hostName.match;
      q += hostName.length;
    }

    if (source[q] !== ':') {
      return null;
    }
    q++;

    const p2 = q;
    const itemKey = parseItemKeyAt(source, q);
    if (itemKey.key === '') {
      return null;
    }
    // SUCCESS_CONT (хвостовой мусор) здесь не ошибка – как != PARSE_FAIL в PHP
    q = itemKey.range.end;

    // ключ без параметров и сразу `(` – откат к последней точке:
    // agent.ping.last(0) → ключ agent.ping, функция last(0)
    if (itemKey.parameters.length === 0 && source[q] === '(') {
      while (q > p2 && source[q] !== '.') {
        q--;
      }
      if (q === p2) {
        return null;
      }
    }
    const p3 = q;

    if (source[q] !== '.') {
      return null;
    }
    q++;

    const fn = parseFunction10(source, q);
    if (fn === null) {
      return null;
    }
    q += fn.length;

    if (source[q] !== '}') {
      return null;
    }
    q++;

    const item = source.slice(p2, p3);
    const data: LegacyTokenData = {
      type: 'function_macro',
      host,
      hostRange,
      item,
      itemRange: { start: p2, end: p3 },
      function: fn.match,
      functionName: fn.name,
      functionRange: { start: p3 + 1, end: p3 + 1 + fn.length },
      parameters: fn.paramsRaw,
    };

    return {
      kind: 'function_macro',
      range: { start: p, end: q },
      match: source.slice(p, q),
      data,
    };
  }

  /** Порт `parseFunctionOnly()`: `{func(param)}` (опция allowFuncOnly). */
  private parseFunctionOnly(p: number): LegacyToken | null {
    const source = this.source;
    let q = p + 1;
    if (source[p] !== '{') {
      return null;
    }

    const fn = parseFunction10(source, q);
    if (fn === null) {
      return null;
    }
    q += fn.length;

    if (source[q] !== undefined && source[q] !== '}') {
      return null;
    }

    const end = Math.min(q + 1, source.length);
    const data: LegacyTokenData = {
      type: 'function_macro',
      host: '',
      hostRange: null,
      item: '',
      itemRange: { start: p + 1, end: p + 1 },
      function: fn.match,
      functionName: fn.name,
      functionRange: { start: p + 1, end: p + 1 + fn.name.length },
      parameters: fn.paramsRaw,
    };

    return {
      kind: 'function_macro',
      range: { start: p, end },
      match: source.slice(p, end),
      data,
    };
  }

  /** `parseUsing()`: токен-оператор из набора, курсор на последнем символе. */
  private parseUsing(cursor: Cursor, needles: string[]): boolean {
    const match = parseSet(this.source, cursor.p, needles);
    if (match === null) {
      return false;
    }
    this.tokens.push(operatorToken(cursor.p, match.match));
    cursor.p += match.length - 1;
    return true;
  }
}

function operatorToken(p: number, match: string): LegacyToken {
  return {
    kind: 'operator',
    range: { start: p, end: p + match.length },
    match,
  };
}

/** Порт `CFunctionIdParser`: `{439}`. */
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
  if (value < 1n || value > 9223372036854775807n) {
    return null;
  }

  return { length: p - pos, match: source.slice(pos, p), id };
}
