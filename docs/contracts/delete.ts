/**
 * Контракт F4: каскадное удаление объектов шаблона.
 *
 * Удаление объекта удаляет и всё, что без него сломает шаблон (порт `deleteForce`
 * из `CItem.php`, `CDiscoveryRule.php`, `CDiscoveryRulePrototype.php`,
 * `CTriggerManager`, `CValueMap.php`, `CTemplate.php`, коммит `zabbix.lock`):
 * зависимые айтемы и правила LLD (`master_item`), триггеры с удалённым объектом
 * в выражении, вложенные прототипы LLD (`parent_discovery_rule`), графи,
 * которые останутся без элементов. Ссылки, снимаемые без удаления объекта,
 * убираются: записи `dependencies` других триггеров, тег `valuemap` у айтемов,
 * элементы графиков и оси, поля виджетов дашбордов, элементы экранов (5.0),
 * записи связанных шаблонов.
 *
 * Формулы вычисляемых айтемов, ссылающиеся на удалённый объект, не удаляются
 * и не меняются – импорт их не разрешает (формула разбирается сервером в
 * рантайме), они только перечисляются (`formulas`).
 *
 * План строится по исходному тексту; `ops` – операции `remove` для `applyEdits`
 * (контракт W1): все замены одного плана попадают в один `WorkspaceEdit`,
 * поэтому один Ctrl+Z откатывает удаление целиком. Когда все элементы списка
 * удалены, снимается и ключ списка (пустой список в экспорт Zabbix не пишется).
 */
import type { EditOp, EditPath } from './edit';
import type { RefRange } from './refs';

/** Цель удаления: ID узла модели (дерево, контракт T1). */
export interface DeleteTarget {
  nodeId: string;
}

/** Вид объекта в плане: вид дерева (T1) плюс графы и дашборды. */
export type DeleteObjectKind =
  | 'template'
  | 'host'
  | 'item'
  | 'item-prototype'
  | 'lld'
  | 'trigger'
  | 'trigger-prototype'
  | 'host-prototype'
  | 'discovery-prototype'
  | 'graph'
  | 'graph-prototype'
  | 'dashboard'
  | 'valuemap';

/** Объект, удаляемый из документа. */
export interface DeletePlanEntry {
  kind: DeleteObjectKind;
  /** Отображаемое имя (label дерева). */
  name: string;
  /** Путь к объекту для `remove`. */
  editPath: EditPath;
  range: RefRange;
}

/** Вид снимаемой ссылки (объект-владелец остаётся). */
export type DeleteModificationKind =
  /** Запись `dependencies` в другом триггере. */
  | 'trigger_dependency'
  /** Тег `valuemap` у айтема/прототипа. */
  | 'valuemap'
  /** Элемент `graph_items` графа. */
  | 'graph_item'
  /** Ось `ymin_item_1`/`ymax_item_1` графа. */
  | 'graph_yaxis'
  /** Поле виджета дашборда. */
  | 'dashboard_field'
  /** Элемент `screen_items` экрана (5.0). */
  | 'screen_item'
  /** Запись связанного шаблона (`templates`, `host_prototypes`, overrides LLD). */
  | 'linked_template';

/** Изменение: снятие ссылки (объект-владелец остаётся в файле). */
export interface DeletePlanModification {
  kind: DeleteModificationKind;
  /** Имя объекта-владельца ссылки. */
  name: string;
  /** Что снимается (короткое описание для диалога). */
  detail: string;
  /** Путь к полю/записи для `remove`. */
  editPath: EditPath;
  range: RefRange;
}

/** Формула вычисляемого айтема, которая перестанет работать. */
export interface DeletePlanFormula {
  /** Имя вычисляемого айтема. */
  name: string;
  /** Текст формулы (`params`). */
  detail: string;
  editPath: EditPath;
  range: RefRange;
}

export interface DeletePlan {
  /** Удаляемые объекты; первый – цель. Отсортированы по позиции в тексте. */
  deletions: DeletePlanEntry[];
  /** Снимаемые ссылки. Отсортированы по позиции в тексте. */
  modifications: DeletePlanModification[];
  /** Формулы, которые перестанут работать (только перечисление). */
  formulas: DeletePlanFormula[];
  /**
   * `true` – цель не найдена либо документ не парсится; план пуст.
   * План «шире цели» (нужно подтверждение): `deletions.length > 1 ||
   * modifications.length > 0 || formulas.length > 0`.
   */
  notFound: boolean;
  /** Операции `remove` для `applyEdits(text, ops)` – всё, что делает план. */
  ops: EditOp[];
}

/**
 * Реализация контракта: `src/core/delete/index.ts`.
 *
 * `planDeletion(text, version, target)` – строит план удаления: рекурсивный
 * каскад по индексам ссылок (S2) и обходу документа; `version` выбирает
 * парсер выражений и расположение value maps (5.0/5.2 – глобальные).
 * Вход не мутируется.
 */
export type PlanDeletion = (text: string, version: string, target: DeleteTarget) => DeletePlan;
