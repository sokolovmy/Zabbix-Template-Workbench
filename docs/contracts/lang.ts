/**
 * Контракт S1: языки внутри полей – ключи айтемов, выражения триггеров
 * (новый синтаксис с 5.4 и старый ≤5.2), формулы вычисляемых айтемов и
 * макросы `{$X}`/`{#X}`.
 *
 * Порты PHP-парсеров Zabbix (коммит `zabbix.lock`): `CItemKey`,
 * `CExpressionParser` (выражения и формулы), `C10TriggerExpression` (старый
 * синтаксис), `CUserMacroParser`/`CLLDMacroParser` и их функциональные
 * варианты, а также нужные им парсеры (`CNumberParser`, `CSetParser`,
 * `CHostNameParser`, `CQueryParser`, `CHistFunctionParser`, `CPeriodParser`,
 * `CFilterParser`, `C10FunctionParser`, `C10FunctionMacroParser`).
 *
 * Все функции чистые (без vscode API), позиции – UTF-16-смещения (`end`
 * исключительный), как `AstRange` контракта P1. Ошибки не прерывают разбор:
 * парсер пишет ошибку с позицией, пропускает битый токен и продолжает
 * (восстановление после ошибок). Пустой `errors` ⇔ PHP-парсер вернул
 * `PARSE_SUCCESS` – текст принят Zabbix.
 */

/** Диапазон в тексте: смещения UTF-16, `end` исключительный. */
export interface LangRange {
  start: number;
  end: number;
}

/**
 * Стабильный код ошибки (текст сообщения – порт формулировок Zabbix).
 * `empty` – вход пуст; `unexpected-end` – текст оборван на середине
 * структуры; `unexpected-token` – токен не разбирается в этой позиции;
 * `unbalanced-level` – не закрыта скобка (старый синтаксис).
 */
export type LangErrorCode = 'empty' | 'unexpected-end' | 'unexpected-token' | 'unbalanced-level';

export interface LangError {
  code: LangErrorCode;
  /** Сообщение в стиле Zabbix (`incorrect syntax near "…"`, …). */
  message: string;
  /** Охват битого текста; нулевой – в точке ожидания. */
  range: LangRange;
}

// ------------------------------------------------------------------ макросы

export type MacroKind = 'user' | 'lld';

/** Функция внутри функционального макроса (`{$X.func(…)}`, `{#X.func(…)}`). */
export interface MacroFunction {
  name: string;
  nameRange: LangRange;
  /** параметры `(...)`; `raw` – как в тексте (кавычки у quoted). */
  parameters: FuncParam[];
  paramsRange: LangRange;
}

/** Параметр функции: `unquoted` – как есть, `quoted` – в кавычках. */
export interface FuncParam {
  type: 'unquoted' | 'quoted';
  range: LangRange;
  /** Сырой текст параметра (у `quoted` – вместе с кавычками). */
  raw: string;
  /** Значение без кавычек (семантика `unquoteParam`). */
  value: string;
}

/** Результат разбора макроса `{$X}`/`{#X}` (и функциональных вариантов). */
export interface MacroResult {
  kind: MacroKind;
  range: LangRange;
  match: string;
  /** Имя: `X` в `{$X}` и `{#X}`. */
  name: string;
  /** Контекст `{$X:ctx}` (расцитированный); null – нет контекста. */
  context: string | null;
  /** Регулярка `{$X:regex:…}`; null – нет. */
  regex: string | null;
  /** Функциональный макрос `{$X.func(…)}`; null – простой макрос. */
  function: MacroFunction | null;
}

export interface UserMacroOptions {
  /** Префикс `regex:` в контексте (места конфигурации макросов). */
  allowRegex?: boolean;
}

// ---------------------------------------------------------------- ключ айтема

export type ItemKeyParamType = 'array' | 'unquoted' | 'quoted';

export interface ItemKeyParam {
  type: ItemKeyParamType;
  /** Сырой текст: у `array` – с квадратными скобками, у `quoted` – с кавычками. */
  raw: string;
  range: LangRange;
  /** Значение: у `array` – без скобок, у `quoted` – расцитированное. */
  value: string;
  /** Вложенные параметры (только у `array`). */
  parameters?: ItemKeyParam[];
}

export interface ItemKeyOptions {
  /** Старые simple checks вида `ftp,{$PORT}` (`18_simple_checks`). */
  simpleChecks?: boolean;
}

export interface ItemKeyParseResult {
  /** Часть ключа до параметров (`key` в `key[1, 2]`). */
  key: string;
  keyRange: LangRange;
  /** Блоки параметров; обычно один `array`-блок `[…]`. */
  parameters: ItemKeyParam[];
  /** Полный разобранный диапазон (без хвостового мусора). */
  range: LangRange;
  errors: LangError[];
}

// ---------------------------------------------------------------- выражения

/** Опции `CExpressionParser` (имена – camelCase PHP-ключей). */
export interface ExpressionOptions {
  /** Макросы `{$MACRO}` и `{{$MACRO}.func()}`. */
  usermacros?: boolean;
  /** Макросы `{#LLD}` и `{{#LLD}.func()}`. */
  lldmacros?: boolean;
  /** Короткое выражение `{439} > {$MAX_THRESHOLD}`. */
  collapsedExpression?: boolean;
  /** Формула вычисляемого айтема вместо выражения триггера. */
  calculated?: boolean;
  /** `{HOST.HOST}` как имя хоста в запросе. */
  hostMacro?: boolean;
  /** `{HOST.HOST}` и `{HOST.HOST<1-9>}` как имя хоста в запросе. */
  hostMacroN?: boolean;
  /** Пустой хост в запросе (`//key`). */
  emptyHost?: boolean;
  /** Экранирование обратного слэша в строковых параметрах (по умолчанию true). */
  escapeBackslashes?: boolean;
  /** Именованные макросы со ссылкой `{HOST.NAME3}`, `{ITEM.VALUE1}`, … */
  macrosN?: string[];
}

/** Типы токенов выражения (порядок и состав – как `CExpressionParserResult`). */
export type ExprTokenKind =
  | 'open_brace'
  | 'close_brace'
  | 'operator'
  | 'number'
  | 'macro'
  | 'user_macro'
  | 'lld_macro'
  | 'string'
  | 'functionid_macro'
  | 'hist_function'
  | 'math_function'
  | 'expression';

/** Запрос `/host/key` (первый параметр history-функции). */
export interface QueryInfo {
  host: string;
  /** null – пустой хост (опция `emptyHost`). */
  hostRange: LangRange | null;
  item: string;
  itemRange: LangRange;
  /** Фильтр формулы `?[tag = "…"]` (только `calculated`); null – нет. */
  filter: FilterInfo | null;
}

/** Токен фильтра `CFilterParser`. */
export interface FilterToken {
  type:
    'open_brace' | 'close_brace' | 'operator' | 'keyword' | 'user_macro' | 'lld_macro' | 'string';
  range: LangRange;
  match: string;
}

export interface FilterInfo {
  range: LangRange;
  tokens: FilterToken[];
}

/** Период `<sec|#num>:<time_shift>` (второй параметр history-функции). */
export interface PeriodInfo {
  /** `#num` или интервал `0|N[smhdwMy]`. */
  secNum: string;
  secNumRange: LangRange;
  /** Сдвиг времени (`now/…`); null – нет сдвига. */
  timeShift: string | null;
  timeShiftRange: LangRange | null;
}

export type HistParamType = 'query' | 'period' | 'quoted' | 'unquoted' | 'empty';

/** Параметр history-функции (`CHistFunctionParser`). */
export interface HistParam {
  type: HistParamType;
  range: LangRange;
  match: string;
  /** Заполнено при `type: 'query'`. */
  query: QueryInfo | null;
  /** Заполнено при `type: 'period'`. */
  period: PeriodInfo | null;
}

/** Параметр math-функции – вложенное выражение. */
export interface MathParam {
  range: LangRange;
  tokens: ExprToken[];
}

/** Дополнительные данные токена; ключ `type` совпадает с `ExprToken.kind`. */
export type ExprTokenData =
  | { type: 'operator'; operator: string }
  | { type: 'number'; value: number; suffix: string | null }
  | { type: 'macro'; macro: string; reference: number | string | null }
  | { type: 'user_macro'; name: string; context: string | null; regex: string | null }
  | { type: 'lld_macro'; name: string }
  | { type: 'string'; value: string }
  | { type: 'functionid_macro'; id: string }
  | { type: 'hist_function'; name: string; parameters: HistParam[] }
  | { type: 'math_function'; name: string; parameters: MathParam[] }
  | { type: 'expression'; tokens: ExprToken[] };

export interface ExprToken {
  kind: ExprTokenKind;
  range: LangRange;
  match: string;
  /** Отсутствует у `open_brace`/`close_brace`. */
  data?: ExprTokenData;
}

export interface ExpressionParseResult {
  tokens: ExprToken[];
  /** Разобранный диапазон (включая завершающие пробелы, как в PHP). */
  range: LangRange;
  /** Пусто ⇔ `CExpressionParser::parse()` вернул `PARSE_SUCCESS`. */
  errors: LangError[];
}

// ------------------------------------------------------- старый синтаксис

/** Опции `C10TriggerExpression` (выражения и формулы ≤5.2). */
export interface LegacyExpressionOptions {
  /** Макросы `{#LLD}` в выражении (по умолчанию true). */
  lldmacros?: boolean;
  /** Функция без пары host:key – `{func(param)}`. */
  allowFuncOnly?: boolean;
  /** Короткое выражение `{439} > {$MAX_THRESHOLD}`. */
  collapsedExpression?: boolean;
  /** Формула вычисляемого айтема вместо выражения триггера. */
  calculated?: boolean;
  /** Макросы, допустимые как имя хоста (`{HOST.HOST}`). */
  hostMacro?: string[];
}

/** Типы токенов старого синтаксиса (`C10TriggerExprParserResult`). */
export type LegacyTokenKind =
  | 'open_brace'
  | 'close_brace'
  | 'operator'
  | 'number'
  | 'function_macro'
  | 'macro'
  | 'user_macro'
  | 'lld_macro'
  | 'string'
  | 'functionid_macro'
  | 'function';

/** Данные `{host:key.func(…)}` (`C10FunctionMacroParser` + `C10FunctionParser`). */
export interface LegacyFunctionMacroData {
  type: 'function_macro';
  host: string;
  /** null – пустой хост. */
  hostRange: LangRange | null;
  item: string;
  itemRange: LangRange;
  /** Функция с параметрами (`last(0)`). */
  function: string;
  functionName: string;
  functionRange: LangRange;
  parameters: FuncParam[];
}

/** Данные функции формулы (`calculated`): `last(host:key)`. */
export interface LegacyFunctionData {
  type: 'function';
  functionName: string;
  functionRange: LangRange;
  parameters: FuncParam[];
}

export type LegacyTokenData =
  | { type: 'number'; value: number; suffix: string | null }
  | { type: 'string'; value: string }
  | { type: 'macro'; macro: string; reference: number | string | null }
  | { type: 'user_macro'; name: string; context: string | null; regex: string | null }
  | { type: 'lld_macro'; name: string }
  | { type: 'functionid_macro'; id: string }
  | LegacyFunctionMacroData
  | LegacyFunctionData;

export interface LegacyToken {
  kind: LegacyTokenKind;
  range: LangRange;
  match: string;
  data?: LegacyTokenData;
}

export interface LegacyExpressionParseResult {
  tokens: LegacyToken[];
  /** Разобранный диапазон (включая завершающие пробелы). */
  range: LangRange;
  /** Пусто ⇔ `C10TriggerExpression::parse()` вернул результат (не false). */
  errors: LangError[];
}

// ------------------------------------------------------------------- вход

/**
 * Реализация контракта: `src/core/lang/`.
 *
 * `parseItemKey` – порт `CItemKey::parse` (ключ айтема, поле `key`).
 * `parseExpression` – порт `CExpressionParser::parse`: выражение триггера
 * (`expression`, `recovery_expression`, зависимости) при
 * `{ usermacros: true, lldmacros: <prototype> }` и формула вычисляемого
 * айтема (`params` при `type: CALCULATED`) при
 * `{ usermacros: true, lldmacros: <flags>, calculated: true, hostMacro: true,
 * emptyHost: true }` – как `validateCalcFormula`/`CCalcFormulaValidator`.
 * `parseLegacyExpression` – порт `C10TriggerExpression::parse` для шаблонов
 * ≤5.2 (триггер: дефолтные опции; формула: `allowFuncOnly` + `calculated`,
 * как `C52CalculatedItemConverter`).
 * `parseUserMacro`/`parseLldMacro` – одиночный макрос в позиции;
 * `scanMacros` – все макросы `{$X}`/`{#X}` (и функциональные варианты) в
 * тексте – для подсветки произвольных полей.
 */
export type ParseItemKey = (text: string, options?: ItemKeyOptions) => ItemKeyParseResult;
export type ParseExpression = (text: string, options?: ExpressionOptions) => ExpressionParseResult;
export type ParseLegacyExpression = (
  text: string,
  options?: LegacyExpressionOptions,
) => LegacyExpressionParseResult;
export type ParseUserMacro = (
  text: string,
  pos?: number,
  options?: UserMacroOptions,
) => MacroResult | null;
export type ParseLldMacro = (text: string, pos?: number) => MacroResult | null;
export type ScanMacros = (text: string) => MacroResult[];
