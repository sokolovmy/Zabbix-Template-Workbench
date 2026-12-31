/**
 * Контракт: индекс ссылок и семантическая проверка (UUID, разрешение
 * ссылок).
 *
 * Источник истины – PHP Zabbix (коммит `zabbix.lock`): `CImportReferencer`
 * (find*ByUuid/ByName/ByKey), `CConfigurationImport::gatherReferences` и
 * `process*` (сообщения «Cannot find …»), `validateUuid`/`validateUuidV7` и
 * `validateObjectsUniqueness` в `CApiInputValidator`.
 *
 * Вход – текст шаблона (`text`) и версия; семантический проход сам выполняет
 * `parseYaml` + `valueFromAst` (контракты P1/V1) и вход не мутирует. Текст
 * нужен для точных позиций в многострочных block-скалярах (выражения/
 * формулы): значение без YAML-отступов не отображается линейно в документ,
 * поэтому `core/lang` разбирается исходный контент по `valueRange`. Ссылки собираются
 * для видов из карточки; разрешение – в пределах файла; неразрешённая
 * ссылка – предупреждение (`reference-unresolved`).
 */
import type { Diagnostic } from './diagnostics';

/** Диапазон в тексте (UTF-16), как `Diagnostic.range`/`AstRange`. */
export interface RefRange {
  start: number;
  end: number;
}

/**
 * Вид ссылки. `dashboard_*` – поля
 * виджетов дашбордов; `screen_item` – ресурс элемента экрана (только 5.0).
 */
export type ReferenceKind =
  | 'master_item'
  | 'valuemap'
  | 'template_group'
  | 'host_group'
  | 'parent_discovery_rule'
  | 'trigger_dependency'
  | 'expression_item'
  | 'formula_item'
  | 'graph_item'
  | 'dashboard_item'
  | 'dashboard_graph'
  | 'dashboard_group'
  | 'dashboard_host'
  | 'screen_item';

/**
 * Цель ссылки – ключ разрешения (как `find*` в `CImportReferencer`).
 * `item` покрывает айтемы, прототипы айтемов и правила LLD (общая таблица
 * `items` и общий `findItemidByKey`).
 */
export type ReferenceTarget =
  | { kind: 'item'; host: string; key: string }
  | { kind: 'valuemap'; host: string; name: string }
  | { kind: 'template_group'; name: string }
  | { kind: 'host_group'; name: string }
  | { kind: 'discovery_rule'; host: string; key: string }
  | { kind: 'trigger'; name: string; expression: string; recovery_expression: string }
  | { kind: 'graph'; host: string; name: string }
  | { kind: 'host'; name: string };

export interface Reference {
  kind: ReferenceKind;
  /** Позиция значения ссылки в тексте. */
  range: RefRange;
  /** XML-путь поля (как `Diagnostic.path`). */
  path: string;
  target: ReferenceTarget;
  /**
   * Для ссылок из выражений/формул: позиции хоста и ключа внутри `range`
   * (диапазоны запроса `core/lang`, сдвинутые в координаты документа). `hostRange`
   * null – пустой хост (`//key` в формуле). Нужны переименованию для точечной замены.
   */
  parts?: { hostRange: RefRange | null; itemRange: RefRange };
  /**
   * Позиция поля `host` в файле (ссылки с явным полем хоста: `graph_item`,
   * `dashboard_item`, `dashboard_graph`, `screen_item`). Нужна переименованию для точечной
   * замены при переименовании шаблона/хоста. Отсутствует, когда хост неявен
   * (`master_item`, `valuemap`, `parent_discovery_rule`) либо ссылка из
   * выражения/формулы (позиция хоста – в `parts.hostRange`).
   */
  hostRange?: RefRange;
}

/** Тип объекта, определённого в файле (цель разрешения ссылок). */
export type RefObjectType =
  | 'template'
  | 'host'
  | 'item'
  | 'item_prototype'
  | 'discovery_rule'
  | 'valuemap'
  | 'trigger'
  | 'trigger_prototype'
  | 'graph'
  | 'graph_prototype'
  | 'template_group'
  | 'host_group'
  | 'dashboard';

/** Объект, определённый в файле. */
export interface RefObject {
  type: RefObjectType;
  /** Имя: шаблон/хост/граф/группа/дашборд; для триггера – `description`. */
  name: string;
  /** Владелец (итем/валюмап/граф): имя шаблона или хоста. */
  host?: string;
  /** Ключ айтема (item/item_prototype/discovery_rule), полностью. */
  key?: string;
  /** Выражение и восстановление (trigger/trigger_prototype). */
  expression?: string;
  recovery_expression?: string;
  uuid?: string;
  /** Позиция определения объекта. */
  range: RefRange;
}

export interface ReferenceIndex {
  objects: RefObject[];
  references: Reference[];
}

/**
 * Результат семантической проверки. Диагностика – в форме контракта V1:
 * `uuid-format`/`uuid-duplicate` – `error`, `reference-unresolved` –
 * `warning`.
 */
export interface SemanticResult {
  index: ReferenceIndex;
  diagnostics: Diagnostic[];
}

export type BuildReferenceIndex = (text: string, version: string) => ReferenceIndex;

export type AnalyzeSemantics = (text: string, version: string) => SemanticResult;

/**
 * Реализация контракта: `src/core/semantic/`. `core/semantic` сам выполняет `parseYaml` +
 * `valueFromAst` по `text`.
 *
 * `buildReferenceIndex(text, version)` – собрать объекты и ссылки.
 * `analyzeSemantics(text, version)` – индекс + диагностики (UUID и разрешение
 * ссылок). `version` выбирает парсер выражений (≤5.2 – старый синтаксис,
 * ≥5.4 – новый; для 5.4 при ошибке нового пробует старый).
 */
