/**
 * Контракт: раскладки форм и сообщения webview ↔ extension.
 *
 * Раскладка – только данные: вкладки → секции → строки. Порядок строк – ровно
 * как в PHP-форме Zabbix (`ui/app/views/`, партиалы `ui/app/partials/`, коммит
 * в `zabbix.lock`). Идентификатор строки (`id`) отделён от пути в схеме
 * (`path`): один `path` может стоять в нескольких строках с разными подписями
 * и условиями видимости (например, `params`, `authtype`, `username`,
 * `password`), но показывается строго одна строка на `path` – это обеспечивает
 * `visibleIf`. Никакого HTML и CSS: раскладку оформляет D1.
 *
 * Источник истины по структуре и видимости – PHP-код Zabbix и условия `if`
 * схемы (`schemas/<версия>.json`), а не память и не скриншоты. Значения в
 * файле шаблона – имена констант (`HTTP_AGENT`, `UNSIGNED`), поэтому условия
 * `visibleIf` сравнивают с именами, а не с числами.
 */

/** Форма, для которой строится раскладка. */
export type FormKind =
  | 'item'
  | 'item-prototype'
  | 'trigger'
  | 'trigger-prototype'
  | 'template'
  | 'discovery-rule'
  | 'discovery-prototype'
  | 'host-prototype'
  /** 5.0/5.2: один глобальный value map и вся ветка Value maps. */
  | 'valuemap'
  | 'valuemaps';

/** Элемент управления строки. */
export type ControlType =
  'text' | 'textarea' | 'select' | 'radio' | 'checkbox' | 'number' | 'interval' | 'code' | 'table';

/** Ширина поля «как в Zabbix»: tiny/small → small, medium → medium, standard → standard, big → full. */
export type FieldWidth = 'small' | 'medium' | 'standard' | 'full';

/** Условие на значение другого поля (путь в схеме). Сравнивает с именами констант. */
export type FieldCondition =
  | { field: string; in: string[] }
  | { field: string; notIn: string[] }
  | { field: string; eq: string }
  | { field: string; ne: string }
  | { field: string; exists: boolean };

/** Условие видимости строки: листевое условие на поле или булева комбинация. */
export type VisibleCondition =
  | FieldCondition
  | { all: VisibleCondition[] }
  | { any: VisibleCondition[] }
  | { not: VisibleCondition };

/** Вариант списка (select/radio): значение в файле и подпись как в Zabbix. */
export interface FormOption {
  value: string;
  label: string;
  /** Подкатегория выпадающего списка (`<optgroup>`); подряд идущие варианты с одной группой объединяются. */
  group?: string;
  /** Вариант доступен с этой версии Zabbix (major.minor); в старых версиях не показывается. */
  since?: string;
}

/**
 * Источник опций для динамического выбора (master item, value map, группа,
 * шаблон). Форма строит выпадающий список с поиском по данным из документа/
 * схемы; `kind` – что загружать, `filter` – отбор (например, только айтемы
 * того же шаблона или айтемы с определённым `value_type`).
 */
export interface OptionSource {
  kind:
    | 'items'
    | 'valuemaps'
    | 'macros'
    | 'host-groups'
    | 'templates'
    | 'triggers'
    | 'inventory-fields'
    | 'telemetry-columns';
  filter?: Record<string, string>;
}

/** Колонка вложенной таблицы (теги, препроцессинг, фильтры, overrides, query). */
export interface TableColumn {
  /** Колонка есть в схеме с этой версии Zabbix. */
  since?: string;
  /** Подпись колонки как в Zabbix. */
  label: string;
  /** Путь поля элемента таблицы относительно корня элемента; null – служебная. */
  path: string | null;
  control?: ControlType;
  width?: FieldWidth;
  required?: boolean;
  /** Checkbox: значение в файле при включённом состоянии (выключен – нет ключа). */
  checkedValue?: string;
  /** Значение, подразумеваемое при отсутствии ключа (для `visibleIf`). */
  defaultValue?: string;
  /** Select телеметрии: список зависит от category/metric points или колонки записи. */
  telemetry?: 'columns' | 'aggregated' | 'conditions' | 'operator';
  /** Поле формулы в одной строке с предыдущим (типом расчёта); активно при `FORMULA`. */
  joinPrevious?: boolean;
  /** Поле показывается в раскрытой карточке записи, а не колонкой списка. */
  inDetails?: boolean;
  /** Поле скрыто, пока в списке `path` меньше двух записей и значение не `FORMULA`. */
  needsSeveral?: string;
  /** Условие видимости колонки (например, `value` условия – только не для EXISTS). */
  visibleIf?: VisibleCondition;
  options?: FormOption[];
  optionSource?: OptionSource;
  /** Вложенные колонки (сложные параметры, вложенные таблицы). */
  columns?: TableColumn[];
}

/**
 * Строка формы. `id` уникален в раскладке; `path` – ключ хранения значения
 * (путь в схеме относительно корня объекта, через точку; null – строка без
 * значения в файле: кнопка, ссылка, заголовок). `visibleIf` решает, показана
 * ли строка; без него строка всегда видимой. `since` – версия Zabbix, с которой
 * поле есть в схеме (для строк, добавленных после 5.0).
 */
export interface FormRow {
  /** Поле формулы в одной строке с предыдущим (типом расчёта); активно при `FORMULA`. */
  joinPrevious?: boolean;
  id: string;
  label: string;
  path: string | null;
  control: ControlType;
  width?: FieldWidth;
  required?: boolean;
  visibleIf?: VisibleCondition;
  since?: string;
  /** Варианты для select/radio (статические). */
  options?: FormOption[];
  /** Источник опций для select (динамические: master item, value map, ...). */
  optionSource?: OptionSource;
  /** Checkbox: значение в файле при включённом/выключенном состоянии. */
  checkedValue?: string;
  uncheckedValue?: string;
  /**
   * Значение, которое Zabbix подразумевает, когда ключа в файле нет
   * (экспорт не пишет значения по умолчанию: нет `status` – это ENABLED,
   * нет `type` – ZABBIX_PASSIVE). Checkbox без него при отсутствии ключа
   * выключен; select показывает этот вариант, а `visibleIf` других строк
   * считает поле равным ему.
   */
  defaultValue?: string;
  /** Колонки для control: table. */
  columns?: TableColumn[];
}

/** Секция внутри вкладки (группа строк). У форм Zabbix обычно одна на вкладку. */
export interface FormSection {
  id: string;
  label: string | null;
  rows: FormRow[];
}

/** Вкладка формы (как `CTabView` в Zabbix: Item, Tags, Preprocessing, ...). */
export interface FormTab {
  id: string;
  label: string;
  sections: FormSection[];
}

/** Раскладка формы: только данные, по вкладкам → секциям → строкам. */
export interface FormLayout {
  /** Данные автодополнения (LLD-макросы, ключи). */
  completions?: {
    macros: string[];
    keys: string[];
    hosts?: Record<string, string[]>;
    triggers?: { name: string; expression: string; recovery_expression: string }[];
  };
  kind: FormKind;
  tabs: FormTab[];
}

/** Значение поля в файле шаблона: скаляр, список или map (объект). */
export type FormScalar = string | number | boolean | null;
export type FormValue = FormScalar | FormValue[] | { [key: string]: FormValue };

/**
 * Сообщения webview → extension. `edit` – изменение поля (путь + значение);
 * `reveal` – курсор к узлу/полю в дереве и тексте; `options` – запрос
 * динамических опций для выбора; `apply`/`revert` – применить/откатить
 * черновик.
 */
export type WebviewMessage =
  | { type: 'ready' }
  | { type: 'edit'; nodeId: string; path: string; value: FormValue }
  | { type: 'reveal'; nodeId: string; path: string | null }
  | { type: 'options'; requestId: number; source: OptionSource; query?: string }
  | { type: 'apply'; nodeId: string }
  | { type: 'revert'; nodeId: string }
  /**
   * Открыть скрипт (шаг препроцессинга JavaScript) в отдельной вкладке
   * редактора VS Code. `key` – устойчивый адрес шага (повторный клик
   * показывает ту же вкладку), `name` – имя вкладки. Пока вкладка открыта,
   * текст синхронизируется в обе стороны (`script-sync` / `script-result`).
   */
  | {
      type: 'edit-script';
      requestId: number;
      nodeId: string;
      key: string;
      name: string;
      value: string;
      ext?: string;
    }
  /** Перейти к вкладке Value mapping шаблона. */
  | { type: 'open-valuemaps' }
  /** Правка скрипта в поле формы: обновить открытую вкладку шага `key`. */
  | { type: 'script-sync'; nodeId: string; key: string; value: string };

/**
 * Сообщения extension → webview. `state` – полная раскладка + значения по
 * путям + контекст узла; `options-result` – опции на запрос; `diagnostics` –
 * ошибки валидатора по путям (контракт V1) для подсветки полей.
 */
export type ExtensionMessage =
  | {
      type: 'state';
      kind: FormKind;
      layout: FormLayout;
      /** Значения по путям (относительно корня объекта); отсутствующий путь – нет тега. */
      values: Record<string, FormValue>;
      /** Версия Zabbix файла (контракт T1) и id узла модели. */
      version: string | null;
      nodeId: string;
    }
  | { type: 'options-result'; requestId: number; options: FormOption[] }
  /**
   * Текст скрипта из вкладки редактора по `requestId` запроса `edit-script`:
   * `final: false` – правка в открытой вкладке, `true` – Apply (оставить) или
   * Discard (значение при открытии); после `final` вкладка закрыта.
   */
  | { type: 'script-result'; requestId: number; nodeId: string; value: string; final: boolean }
  | { type: 'activate-tab'; tab: string }
  /** Команда «показать подсказки» для поля с фокусом. */
  | { type: 'suggest' }
  | { type: 'diagnostics'; entries: { path: string; message: string; severity: string }[] };

/**
 * Реализация раскладок: `src/core/forms/<форма>.layout.ts` (только данные).
 * вычисляем visibility: `src/core/forms/visibility.ts` (чистая функция над
 * `VisibleCondition` и значениями полей). Оформлением раскладки не правят.
 */
export type EvaluateVisible = (
  condition: VisibleCondition | undefined,
  values: Record<string, FormValue>,
) => boolean;
