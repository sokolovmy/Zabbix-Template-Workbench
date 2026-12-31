/**
 * Подсветка выражений и формул в редакторе формы – токены на лексерах
 * `core/lang` ( `parseExpression` / `parseLegacyExpression`, контракт
 * `src/contracts/lang.ts`). Маппинг токенов – как у `core/highlight`
 * (`src/core/highlight/index.ts`): операторы, числа, строки, макросы, имена
 * функций и host/item; ошибки разбора – подчёркиванием (восстановление
 * парсеров `core/lang` инкрементальное, токены не скрываются).
 *
 * Позиции – смещения UTF-16 текста поля (CodeMirror работает в тех же
 * координатах). Чистая функция: без DOM и vscode API.
 */
import type { ExprToken, LegacyToken, LangError } from '../../contracts/lang';
import { parseExpression, parseLegacyExpression } from '../../core/lang';

/** CSS-класс токена (цвета – в `zbx-form.css`, только `var(--vscode-*)`). */
export type ExprTokenClass =
  | 'zbx-tok-operator'
  | 'zbx-tok-number'
  | 'zbx-tok-string'
  | 'zbx-tok-macro'
  | 'zbx-tok-function'
  | 'zbx-tok-variable'
  | 'zbx-tok-error';

export interface ExprHighlightToken {
  start: number;
  end: number;
  cls: ExprTokenClass;
}

export interface ExprHighlightOptions {
  /** Формула вычисляемого айтема (`calculated`-опции парсера). */
  calculated: boolean;
  /** Старый синтаксис ≤5.2 (`usesLegacySyntax` в codeLang.ts). */
  legacy: boolean;
}

const push = (out: ExprHighlightToken[], start: number, end: number, cls: ExprTokenClass): void => {
  const s = Math.max(0, start);
  const e = Math.max(s, end);
  if (e <= s) return;
  out.push({ start: s, end: e, cls });
};

function mapExprTokens(tokens: ExprToken[], out: ExprHighlightToken[]): void {
  for (const t of tokens) {
    switch (t.kind) {
      case 'operator':
        push(out, t.range.start, t.range.end, 'zbx-tok-operator');
        break;
      case 'number':
        push(out, t.range.start, t.range.end, 'zbx-tok-number');
        break;
      case 'string':
        push(out, t.range.start, t.range.end, 'zbx-tok-string');
        break;
      case 'user_macro':
      case 'lld_macro':
      case 'macro':
      case 'functionid_macro':
        push(out, t.range.start, t.range.end, 'zbx-tok-macro');
        break;
      case 'hist_function': {
        if (t.data?.type !== 'hist_function') break;
        // имя функции; кавыченные параметры – строки (как `core/highlight`)
        push(out, t.range.start, t.range.start + t.data.name.length, 'zbx-tok-function');
        for (const param of t.data.parameters) {
          if (param.type === 'quoted') {
            push(out, param.range.start, param.range.end, 'zbx-tok-string');
          }
        }
        break;
      }
      case 'math_function': {
        if (t.data?.type !== 'math_function') break;
        push(out, t.range.start, t.range.start + t.data.name.length, 'zbx-tok-function');
        for (const param of t.data.parameters) {
          mapExprTokens(param.tokens, out);
        }
        break;
      }
      default:
        break;
    }
  }
}

function mapLegacyTokens(tokens: LegacyToken[], out: ExprHighlightToken[]): void {
  for (const t of tokens) {
    switch (t.kind) {
      case 'operator':
        push(out, t.range.start, t.range.end, 'zbx-tok-operator');
        break;
      case 'number':
        push(out, t.range.start, t.range.end, 'zbx-tok-number');
        break;
      case 'string':
        push(out, t.range.start, t.range.end, 'zbx-tok-string');
        break;
      case 'macro':
      case 'user_macro':
      case 'lld_macro':
      case 'functionid_macro':
        push(out, t.range.start, t.range.end, 'zbx-tok-macro');
        break;
      case 'function_macro': {
        if (t.data?.type !== 'function_macro') break;
        const d = t.data;
        if (d.hostRange !== null) {
          push(out, d.hostRange.start, d.hostRange.end, 'zbx-tok-variable');
        }
        push(out, d.itemRange.start, d.itemRange.end, 'zbx-tok-variable');
        // имя функции (functionRange включает параметры – берём длину имени)
        push(
          out,
          d.functionRange.start,
          d.functionRange.start + d.functionName.length,
          'zbx-tok-function',
        );
        for (const param of d.parameters) {
          if (param.type === 'quoted') {
            push(out, param.range.start, param.range.end, 'zbx-tok-string');
          }
        }
        break;
      }
      case 'function': {
        if (t.data?.type !== 'function') break;
        const d = t.data;
        push(out, d.functionRange.start, d.functionRange.end, 'zbx-tok-function');
        for (const param of d.parameters) {
          push(
            out,
            param.range.start,
            param.range.end,
            param.type === 'quoted' ? 'zbx-tok-string' : 'zbx-tok-variable',
          );
        }
        break;
      }
      default:
        break;
    }
  }
}

function pushErrors(errors: LangError[], text: string, out: ExprHighlightToken[]): void {
  for (const e of errors) {
    // Нулевой диапазон – в точке ожидания: подчёркиваем символ, на котором
    // парсер остановился (за текстом подчёркивать нечего).
    const end =
      e.range.end > e.range.start ? e.range.end : Math.min(e.range.start + 1, text.length);
    push(out, e.range.start, end, 'zbx-tok-error');
  }
}

/**
 * Токены подсветки текста выражения/формулы: отсортированы по `start`, не
 * пересекаются (пересечения отбрасываются – первое вхождение важнее;
 * ошибки, пересекающие токен, пропускаются: подчёркивание важнее только
 * там, где токена нет). Пустой текст – пустой список.
 */
export function exprHighlightTokens(
  text: string,
  opts: ExprHighlightOptions,
): ExprHighlightToken[] {
  const out: ExprHighlightToken[] = [];
  if (text === '') return out;
  if (opts.legacy) {
    const res = parseLegacyExpression(
      text,
      opts.calculated
        ? { calculated: true, allowFuncOnly: true }
        : { lldmacros: true, allowFuncOnly: true },
    );
    mapLegacyTokens(res.tokens, out);
    pushErrors(res.errors, text, out);
  } else {
    const res = parseExpression(
      text,
      opts.calculated
        ? { usermacros: true, lldmacros: true, calculated: true, hostMacro: true, emptyHost: true }
        : { usermacros: true, lldmacros: true },
    );
    mapExprTokens(res.tokens, out);
    pushErrors(res.errors, text, out);
  }
  out.sort((a, b) => a.start - b.start || a.end - b.end);
  const result: ExprHighlightToken[] = [];
  let lastEnd = -1;
  for (const tok of out) {
    if (tok.start < lastEnd) continue;
    result.push(tok);
    lastEnd = tok.end;
  }
  return result;
}
