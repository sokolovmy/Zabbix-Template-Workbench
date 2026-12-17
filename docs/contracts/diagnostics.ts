/**
 * Контракт V1: движок правил валидации и диагностики.
 *
 * Порт `CImportValidatorGeneral::doValidateRecursive/getResultRule/
 * multipleRuleMatched` (коммит `zabbix.lock`). Движок не бросает исключения,
 * не мутирует вход и собирает все ошибки. Данные и правила приходят
 * нормализованными (см. `ValueNode`); привязку к AST делает
 * `src/core/rules/ast.ts`, функции-хуки подключает V2/V3 через `HookRegistry`.
 */

/** Биты флага `type` из defines.inc.php (значения совпадают с PHP). */
export const XML = {
  STRING: 0x01,
  ARRAY: 0x02,
  INDEXED_ARRAY: 0x04,
  REQUIRED: 0x08,
  MULTIPLE: 0x10,
  IGNORE_TAG: 0x20,
} as const;

/** Ссылка на PHP-функцию/метод/замыкание из `schema/*.json` (`functions.json`). */
export interface RuleFn {
  readonly $fn: string;
}

export function isRuleFn(v: unknown): v is RuleFn {
  return (
    typeof v === 'object' &&
    v !== null &&
    !Array.isArray(v) &&
    typeof (v as { $fn?: unknown }).$fn === 'string'
  );
}

/** Условие `if` ветки XML_MULTIPLE: поле данных или хук-предикат. */
export type MultipleCondition = { tag: string; in: Record<string, string> } | RuleFn;

/**
 * Правило валидации (`getSchema()` валидаторов Zabbix, сериализован
 * `scripts/php/dump.php`). Неизвестные поля JSON (в т.ч. `flags`,
 * `export_default`) не используются и молча игнорируются.
 */
export interface Rule {
  /** Битовая маска `XML.*`; 0 – только хуки (`ex_validate`/`preprocessor`). */
  type: number;
  /** Вложенные правила: map тегов у ARRAY, список веток у MULTIPLE. */
  rules?: Record<string, Rule> | Rule[];
  /** Ключ элементов у INDEXED_ARRAY. */
  prefix?: string;
  /** Дополнительный неиндексируемый тег у INDEXED_ARRAY (`screens`). */
  extra?: string;
  /** Разрешённые константы: «число → имя». В файле шаблона стоят имена. */
  in?: Record<string, string>;
  /** Значение по умолчанию (для `in` – числовой ключ, имя берётся из `in`). */
  default?: string | number;
  /** Проверять неизвестные теги (ARRAY); по умолчанию true. */
  check_unexpected?: boolean;
  ex_required?: RuleFn;
  ex_validate?: RuleFn;
  ex_rules?: RuleFn;
  preprocessor?: RuleFn;
  import?: RuleFn;
  /** Ветка XML_MULTIPLE: условие выбора (else – ветка по умолчанию). */
  if?: MultipleCondition;
  else?: true;
}

/** Скаляр после типизации парсера (PHP: не строка и не массив – «скаляр»). */
export type ValueScalar = string | number | boolean | null;

interface ValueNodeBase {
  /** Диапазон в тексте (UTF-16); null – узел синтезирован (implicit/дефолт). */
  range: { start: number; end: number } | null;
  /**
   * Диапазон ключа записи, из которой получен узел (YAML mapping); null/
   * отсутствует – элемент последовательности, корень или синтезированный
   * узел. Нужен движку для диапазонов `unexpected-tag`/`missing-tag` (X1).
   */
  keyRange?: { start: number; end: number } | null;
}

export interface ValueScalarNode extends ValueNodeBase {
  kind: 'scalar';
  value: ValueScalar;
  /**
   * Диапазон контента скаляра (без кавычек/заголовка блока); для implicit –
   * null. У `plain` совпадает с `range`. Нужен потребителям, сопоставляющим
   * смещения внутри значения (S2: выражения) с позициями в тексте.
   */
  valueRange?: { start: number; end: number } | null;
}

/**
 * Контейнер с именованными ключами (PHP-массив): mapping и списки XML-формата
 * (ключи `item`, `item1`, …) – здесь; YAML/JSON-последовательности (ключи
 * `0`, `1`, …) нормализуются в `ordered` с ключами-индексами.
 */
export interface ValueMapNode extends ValueNodeBase {
  kind: 'map';
  entries: Map<string, ValueNode>;
  /** Порядок ключей исходного контейнера; пустой массив ≙ PHP-пустой массив. */
  keys: string[];
  /**
   * Диапазоны ключей записей этого map (X1); null/отсутствует – недоступен
   * (синтезированный map или list). Движок берёт отсюда диапазон для
   * `unexpected-tag`.
   */
  keyRanges?: Map<string, { start: number; end: number }> | null;
}

/**
 * Последовательность YAML/JSON (конвертер `CArrayImportConverter`): узел
 * ведёт себя как map с ключами `0…n-1`; для INDEXED_ARRAY ключи валидны при
 * любом `strict`.
 */
export interface ValueListNode extends ValueNodeBase {
  kind: 'list';
  items: ValueNode[];
}

export type ValueNode = ValueScalarNode | ValueMapNode | ValueListNode;

/** Формат источника документа (X2a/X2b): влияет на карту экранирования и вставки. */
export type SourceFormat = 'yaml' | 'xml' | 'json';

/** Режимы движка; для диагностики по открытому файлу – `{ strict:true, preview:true }` (как oracle). */
export interface ValidateContext {
  /** Формат источника – влияет на проверку ключей INDEXED_ARRAY в strict. */
  format: 'yaml' | 'xml' | 'json';
  /** Проверять ключи-имена в INDEXED_ARRAY (валидатор всегда включает на 1-м шаге). */
  strict: boolean;
  /** Preview: данные не меняются – дефолты не подставляются, import-хуки не зовутся. */
  preview: boolean;
  /** Вызывать хуки; unknown-hook сообщает `HookRegistry`. */
  hooks?: HookRegistry;
}

/**
 * Сервис движка, передаваемый хукам (порт `$this->doValidate` и `throw`
 * внутри хука). Реализует его `src/core/rules/engine.ts`.
 */
export interface HookApi {
  /** `doValidate($rules, $data, $path)`: диагностики идут в общий накопитель прохода. */
  validate(rule: Rule, data: ValueNode, path: string): void;
  /** `throw new Exception(_s('Invalid tag "%1$s": %2$s.', $path, $inner))` из хука. */
  error(path: string, inner: string, code: DiagnosticCode, tag?: string | null): void;
}

export interface HookRegistry {
  /** Есть ли хук с таким id (иначе движок сообщит `unknown-hook`). */
  has(id: string): boolean;
  /**
   * Вызов хука (`preprocessor`, `import`, `ex_validate`); null – пропуск
   * (`call`-хук `ex_rules` валидатор не зовёт – он у конвертера, см. DECISIONS V1).
   * Возвращённый узел заменяет проверяемый (как `$data = call_user_func(...)` в PHP).
   */
  call(
    id: string,
    value: ValueNode,
    parent: ValueMapNode | null,
    path: string,
    api: HookApi,
  ): ValueNode | null;
  /** `ex_required` и предикат `if`; null – пропуск. */
  predicate(
    id: string,
    data: ValueMapNode,
    parent: ValueMapNode | null,
    path: string,
    api: HookApi,
  ): boolean | null;
}

/** Код стабильнее текста: текст = порт сообщений Zabbix (`docs/AGENTS.md`), код – для тестов. */
export type DiagnosticCode =
  | 'scalar-expected'
  | 'array-expected'
  | 'unexpected-tag'
  | 'missing-tag'
  | 'unexpected-constant'
  | 'incorrect-multiple-rule'
  | 'internal-error'
  | 'unknown-hook'
  /** S2: невалидный формат UUID (порт `validateUuid`/`CUuidV7Validator`). */
  | 'uuid-format'
  /** V3: невалидный формат даты (порт `validateDateTime`, тег `date` 5.0–6.2). */
  | 'date-format'
  /** S2: дубликат UUID в файле (порт `validateObjectsUniqueness`). */
  | 'uuid-duplicate'
  /** X1: `zabbix_export` без `version` – схема не выбирается, валидация невозможна. */
  | 'missing-version'
  /** S2: ссылка не разрешается в пределах файла – предупреждение. */
  | 'reference-unresolved';

export type DiagnosticSeverity = 'error' | 'warning' | 'info';

/**
 * `error` – данные не проходят валидатор (текст дословно как у PHP);
 * `warning` – S2: ссылка за пределы файла (в Zabbix – ошибка импорта,
 * в редакторе – предупреждение);
 * `info` – пропущенные хуки V2/V3 и внутренние ошибки, на валидность данных не влияют.
 */
export interface Diagnostic {
  code: DiagnosticCode;
  severity: DiagnosticSeverity;
  /** Сообщение в стиле Zabbix: `Invalid tag "path": текст`. */
  message: string;
  /** XML-путь (`/zabbix_export/templates/template(1)`). */
  path: string;
  /** Тег, о котором сообщение (для `unexpected-tag`/`missing-tag`); иначе null. */
  tag: string | null;
  /** Охват в тексте; null – точку ошибки знает только путь (нет привязки к AST). */
  range: { start: number; end: number } | null;
  /** Идентификатор хука для `unknown-hook`. */
  fn?: string;
}

export interface RuleValidationResult {
  diagnostics: Diagnostic[];
  /** Только `severity:'error'`. */
  hasErrors: boolean;
  /** `true` ⇔ ни один узел не был обрезан – результат применим к целому документу. */
  complete: boolean;
}

/**
 * Реализация контракта: `src/core/rules/engine.ts`.
 *
 * `validateRules(rule, data, path, ctx)` – единственный вход движка.
 * `data` не мутируется; подставленные дефолты видны только внутри прохода
 * (`preview:false`) и не возвращаются.
 */
export type ValidateRules = (
  rule: Rule,
  data: ValueNode,
  path: string,
  ctx: ValidateContext,
) => RuleValidationResult;
