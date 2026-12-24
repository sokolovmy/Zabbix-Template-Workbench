/**
 * Контракт T1: модель дерева объектов.
 *
 * Текст документа – единственная модель данных (docs/AGENTS.md): модель строится
 * из AST (контракт P1) и не хранит собственных значений. Дерево – представление
 * модели, структура строго по «Решениям по редактору» инструкции:
 *
 *   Шаблоны
 *   └─ <шаблон>
 *      ├─ Items
 *      ├─ Triggers (триггеры айтемов и корневые triggers файла)
 *      └─ LLD
 *         └─ <LLD name>
 *            ├─ Item prototypes
 *            ├─ Trigger prototypes
 *            ├─ Host prototypes
 *            └─ Discovery prototypes (7.4+) – рекурсивно
 *   Value maps (только 5.0 и 5.2, где они глобальные)
 *
 * Graphs, graph prototypes, dashboards и screens в дереве не показываются.
 * Корневые `triggers` привязываются к шаблону по выражениям; узел
 * «Без привязки» появляется, только если есть объекты с неразрешённой ссылкой.
 */

/** Диапазон в тексте (UTF-16, `end` исключительный): см. `ast.ts`. */
export interface ModelRange {
  start: number;
  end: number;
}

/** Тип узла модели. */
export type ModelNodeKind =
  | 'templates-root'
  | 'valuemaps-root'
  | 'template'
  | 'items'
  | 'item'
  | 'triggers'
  | 'trigger'
  | 'lld'
  | 'item-prototypes'
  | 'item-prototype'
  | 'trigger-prototypes'
  | 'trigger-prototype'
  | 'host-prototypes'
  | 'host-prototype'
  | 'discovery-prototypes'
  | 'discovery-prototype'
  | 'valuemap';

/**
 * Узел модели. `id` стабилен между перестроениями: UUID объекта, если он есть
 * в файле (5.4+), иначе `тип:шаблон:ключ` (5.0/5.2). `range` – охват узла в
 * тексте (у контейнеров – охват секции); `diagnostics` – ошибки валидатора,
 * привязанные к узлу или его потомкам (для значков в дереве).
 */
export interface ModelNode {
  id: string;
  kind: ModelNodeKind;
  /** Отображаемое имя (без «<...>»); у корневых узлов – заголовок секции. */
  label: string;
  range: ModelRange | null;
  /** Идентификаторы потомков в порядке файла. */
  children: string[];
  /** `id` родителя; у корневых узлов null. */
  parent: string | null;
  /** Коды диагностик (контракт V1) в узле или его поддереве. */
  diagnostics: string[];
  /** `true` – узел «Без привязки» (неточная привязка корневых триггеров). */
  unlinked?: boolean;
  /** Severity триггера (`priority`) – цвет значка. */
  priority?: string;
}

/**
 * Результат построения модели. `nodes` – все узлы (корни в `roots`);
 * `version` – версия Zabbix из файла (null – не zabbix_export или не найдена);
 * `parseErrors` – ошибки парсера (частичное дерево).
 */
export interface TemplateModel {
  version: string | null;
  nodes: Map<string, ModelNode>;
  roots: string[];
  parseErrors: { message: string; line: number }[];
}

/**
 * Реализация контракта: `src/core/model/model.ts`.
 *
 * `buildModel(text, schemasDir, format?)` – единственный вход: парсит
 * документ (формат – из текста или явный, X2c), строит модель и находит
 * ошибки валидатора (контракт V1) для значков.
 * `findNode(model, predicate)` – поиск по имени (регистронезависимый,
 * подстрока), возвращает `id` первого совпадения в порядке обхода.
 * `revealRange(model, id)` – диапазон для перехода к тексту (у контейнеров –
 * начало секции, у объектов – строка имени).
 */
export type BuildModel = (
  text: string,
  schemasDir: string,
  format?: 'yaml' | 'xml' | 'json',
) => TemplateModel;
export type FindNode = (model: TemplateModel, query: string) => string | null;
export type RevealRange = (model: TemplateModel, id: string) => ModelRange | null;
