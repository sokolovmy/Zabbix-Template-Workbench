/**
 * D1b: отрисовка раскладки формы (контракт `view.ts`) в HTML примитивами D1a.
 * D1c: вложенные блоки вместо диалогов Zabbix – выбор объекта с поиском
 * (multiselect), шаги препроцессинга строками, раскрывающимися на месте,
 * вложенные колонки `TableColumn.columns` и раскрывающиеся строки таблиц
 * (карточки overrides).
 *
 * Чистая функция: `FormLayout` + значения по путям → HTML-строка. Имена
 * классов – как в эталоне `docs/ui-reference/` (`.form-grid`,
 * `.form-field`, `.ui-tabs-nav`, `.table-forms-separator`,
 * `.element-table-add/remove`, `.preprocessing-list-item`,
 * `.multiselect-control`…), оформление – только `zbx-form.css`.
 *
 * Видимость строки: `visibleIf` через `evaluateVisible` и `since` (строка
 * скрыта, если версия файла старьше). Строки без `path` – подпись без поля.
 * Все значения и подписи экранируются, поэтому результат безопасен для
 * вставки в webview (правило D1: никакого `innerHTML` с данными файла –
 * рендерер не подставляет данные без экранирования).
 *
 * Не часть D1c (записано в `docs/handoff/D1c.md`): `control: code` рисуется
 * textarea (multilineinput Zabbix – задача правок); опции select'ов берутся
 * только из раскладки/`opts.options` (пустые опции – запрос в
 * `docs/handoff/D1-requests.md`); подключение раскрывающихся карточек
 * overrides ждёт раскладку discovery-rule (F1).
 */
import type {
  FormLayout,
  FormOption,
  FormRow,
  FormValue,
  OptionSource,
  TableColumn,
} from '../../../docs/contracts/view';
import { evaluateVisible } from '../../core/forms/visibility';

export interface RenderOptions {
  /** Разрешённые опции строк с `optionSource` (id строки → список). */
  options?: Record<string, FormOption[]>;
  /** Версия файла Zabbix (строки `since` старше версии скрыты). */
  version?: string;
}

/** Ширины полей как в Zabbix (`ZBX_TEXTAREA_*_WIDTH`, решение D1a). */
const WIDTH_PX: Record<string, string> = {
  small: '150px',
  medium: '270px',
  standard: '453px',
  full: '100%',
};

/**
 * D1c: `optionSource`-строки, которые Zabbix рисует multiselect'ом с поиском
 * (master item, value map, группа, шаблон, триггер). Остальные виды
 * (inventory-fields, telemetry-columns, macros) – нативный select, как z-select
 * в эталоне. Типы расходятся в `docs/forms/item.diff.md`.
 */
const OBJECT_OPTION_KINDS: ReadonlySet<OptionSource['kind']> = new Set([
  'items',
  'valuemaps',
  'host-groups',
  'templates',
  'triggers',
]);

/**
 * D1c: таблицы, которые Zabbix рисует списком шагов
 * (`ui/app/partials/item.edit.preprocessing.tab.php`:
 * `ul.preprocessing-list` с карточками, раскрывающимися на месте).
 * Идентификатор строки в раскладках F1 стабилен (`preprocessing` у item и
 * item-prototype); решение – `docs/DECISIONS.md` (раздел D1c).
 */
const STEP_LIST_ROW_IDS: ReadonlySet<string> = new Set(['preprocessing']);

const isStepListRow = (row: FormRow): boolean =>
  row.control === 'table' &&
  (STEP_LIST_ROW_IDS.has(row.id) || (row.path !== null && STEP_LIST_ROW_IDS.has(row.path)));

/** Колонка с вложенными колонками (группа: условия/операции override). */
const hasNestedColumns = (column: TableColumn): boolean =>
  column.columns !== undefined && column.columns.length > 0;

/** Записи таблицы из значения по `path` (массив объектов). */
const recordsOf = (raw: FormValue | undefined): Record<string, FormValue>[] =>
  Array.isArray(raw)
    ? raw.map((item) =>
        item !== null && typeof item === 'object' && !Array.isArray(item)
          ? (item as Record<string, FormValue>)
          : {},
      )
    : [];

/** Значение по точечному пути внутри записи таблицы (`filter.conditions`). */
const lookup = (record: Record<string, FormValue>, path: string): FormValue | undefined =>
  path.split('.').reduce<FormValue | undefined>((acc, key) => {
    if (acc !== null && typeof acc === 'object' && !Array.isArray(acc)) {
      return (acc as Record<string, FormValue>)[key];
    }
    return undefined;
  }, record);

const escapeHtml = (value: string): string =>
  value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

const esc = (value: string | null | undefined): string => escapeHtml(value ?? '');

const scalarOf = (value: FormValue | undefined | null): string =>
  value === undefined || value === null ? '' : typeof value === 'string' ? value : String(value);

/** Версия `version` не старше `since` (сравнение major.minor). */
const versionAtLeast = (since: string, version: string): boolean => {
  const [sm, ss = 0] = since.split('.').map(Number);
  const [vm, vs = 0] = version.split('.').map(Number);
  return vm > sm || (vm === sm && vs >= ss);
};

const rowVisible = (
  row: FormRow,
  values: Record<string, FormValue>,
  opts: RenderOptions,
): boolean => {
  if (
    row.since !== undefined &&
    opts.version !== undefined &&
    !versionAtLeast(row.since, opts.version)
  ) {
    return false;
  }
  return row.visibleIf === undefined || evaluateVisible(row.visibleIf, values);
};

const widthStyle = (row: FormRow): string => {
  const width = row.width === undefined ? undefined : WIDTH_PX[row.width];
  return width === undefined ? '' : ` style="width: ${width}"`;
};

const optionsOf = (row: FormRow, opts: RenderOptions): FormOption[] =>
  row.options ?? opts.options?.[row.id] ?? [];

/**
 * D1c: выбор объекта с поиском – повторение multiselect Zabbix
 * (`.multiselect-control` > `.multiselect[data-field-type=multiselect]` +
 * выпадающий список `.multiselect-available`, эталон: master item и value
 * map в `docs/ui-reference/item-Item.html`). Выбранное значение – в скрытом
 * input по `path`, подпись – в видимом поле; список фильтрует JS webview
 * (предпросмотр: `preview.ts`). Кнопка Select и токен выбранного значения –
 * без расхождений см. `docs/forms/item.diff.md`.
 */
function renderPicker(
  row: FormRow,
  values: Record<string, FormValue>,
  opts: RenderOptions,
): string {
  const current = scalarOf(row.path === null ? undefined : values[row.path]);
  const options = optionsOf(row, opts);
  const currentLabel = options.find((option) => option.value === current)?.label ?? current;
  const required = row.required === true ? ' aria-required="true"' : '';
  const items = options
    .map(
      (option) =>
        `<li role="option" data-value="${esc(option.value)}"${
          option.value === current ? ' aria-selected="true"' : ''
        }>${esc(option.label)}</li>`,
    )
    .join('');
  const hidden =
    row.path === null
      ? ''
      : `<input type="hidden" name="${esc(row.path)}" value="${esc(current)}" />`;
  return (
    `<div class="multiselect-control">` +
    `<div class="multiselect" role="application" data-field-type="multiselect" data-option-source="${esc(
      row.optionSource?.kind ?? '',
    )}"${widthStyle(row)}>` +
    hidden +
    `<input type="text" class="input" id="${esc(row.id)}" autocomplete="off" placeholder="type here to search" value="${esc(
      currentLabel,
    )}"${required} />` +
    `<ul class="multiselect-available multiselect-suggest" role="listbox" aria-label="${esc(
      row.label,
    )}" hidden>${items}</ul>` +
    `</div></div>`
  );
}

function renderSelect(
  row: FormRow,
  values: Record<string, FormValue>,
  opts: RenderOptions,
): string {
  if (row.optionSource !== undefined && OBJECT_OPTION_KINDS.has(row.optionSource.kind)) {
    return renderPicker(row, values, opts);
  }
  const current = scalarOf(row.path === null ? undefined : values[row.path]);
  const options = optionsOf(row, opts)
    .map(
      (option) =>
        `<option value="${esc(option.value)}"${option.value === current ? ' selected="selected"' : ''}>${esc(
          option.label,
        )}</option>`,
    )
    .join('');
  const required = row.required === true ? ' aria-required="true"' : '';
  return `<select id="${esc(row.id)}" name="${esc(row.path ?? row.id)}"${required}${widthStyle(
    row,
  )}>${options}</select>`;
}

function renderRadio(row: FormRow, values: Record<string, FormValue>): string {
  const current = scalarOf(row.path === null ? undefined : values[row.path]);
  const items = (row.options ?? [])
    .map(
      (option, index) =>
        `<li><input type="radio" id="${esc(row.id)}_${index}" name="${esc(
          row.path ?? row.id,
        )}" value="${esc(option.value)}"${
          option.value === current ? ' checked="checked"' : ''
        } /><label for="${esc(row.id)}_${index}">${esc(option.label)}</label></li>`,
    )
    .join('');
  return `<ul id="${esc(row.id)}" data-field-type="radio-list" class="radio-list-control" aria-labelledby="${esc(
    row.id,
  )}-label">${items}</ul>`;
}

function renderCheckbox(row: FormRow, values: Record<string, FormValue>): string {
  const value = row.path === null ? undefined : values[row.path];
  const checked = value !== undefined && scalarOf(value) === (row.checkedValue ?? 'YES');
  return `<input type="checkbox" id="${esc(row.id)}" name="${esc(row.path ?? row.id)}" class="checkbox-radio" value="${esc(
    row.checkedValue ?? '1',
  )}"${checked ? ' checked="checked"' : ''} /><label for="${esc(row.id)}"><span></span></label>`;
}

function renderTextLike(row: FormRow, values: Record<string, FormValue>, tag: string): string {
  const value = esc(scalarOf(row.path === null ? undefined : values[row.path]));
  const required = row.required === true ? ' aria-required="true"' : '';
  if (tag === 'textarea') {
    return `<textarea id="${esc(row.id)}" name="${esc(row.path ?? row.id)}" rows="7"${required}${widthStyle(
      row,
    )}>${value}</textarea>`;
  }
  return `<input type="${tag}" id="${esc(row.id)}" name="${esc(row.path ?? row.id)}" value="${value}"${required}${widthStyle(
    row,
  )} />`;
}

/** Контрол ячейки таблицы без обёртки `<td>` (используется и в шагах). */
function renderCellControl(
  column: TableColumn,
  record: Record<string, FormValue>,
  id?: string,
): string {
  const value = scalarOf(column.path === null ? undefined : record[column.path]);
  const required = column.required === true ? ' aria-required="true"' : '';
  const idAttr = id === undefined ? '' : ` id="${esc(id)}"`;
  switch (column.control) {
    case 'select': {
      const options = (column.options ?? [])
        .map(
          (option) =>
            `<option value="${esc(option.value)}"${option.value === value ? ' selected="selected"' : ''}>${esc(
              option.label,
            )}</option>`,
        )
        .join('');
      return `<select name="${esc(column.path ?? '')}"${idAttr}${required}>${options}</select>`;
    }
    case 'number':
      return `<input type="number" name="${esc(column.path ?? '')}"${idAttr} value="${esc(
        value,
      )}"${required} />`;
    case 'textarea':
      return `<textarea name="${esc(column.path ?? '')}"${idAttr} rows="3"${required}>${esc(
        value,
      )}</textarea>`;
    default:
      return `<input type="text" name="${esc(column.path ?? '')}"${idAttr} value="${esc(
        value,
      )}"${required} style="width: 100%" />`;
  }
}

function renderCell(column: TableColumn, record: Record<string, FormValue>): string {
  return `<td>${renderCellControl(column, record)}</td>`;
}

/**
 * D1c: вложенная таблица группы колонок (`TableColumn.columns`). Записи –
 * массив по точечному `path` группы внутри записи строки (например,
 * `filter.conditions`); пути вложенных колонок – относительно вложенной
 * записи. Так рисуются условия и операции override карточкой (эталон
 * структуры: `popup.lldoverride.php`); подключение – когда F1 добавит
 * раскладку discovery-rule (запрос в `docs/handoff/D1-requests.md`).
 */
function renderNestedTable(group: TableColumn, record: Record<string, FormValue>): string {
  const records = recordsOf(group.path === null ? undefined : lookup(record, group.path));
  const columns = group.columns ?? [];
  const body = records
    .map((nested) => {
      const cells = columns
        .map((column) => {
          if (column.visibleIf !== undefined && !evaluateVisible(column.visibleIf, nested)) {
            return '<td></td>';
          }
          return renderCell(column, nested);
        })
        .join('');
      return `<tr class="form_row"><td class="td-drag-icon"><div class="drag-icon"></div></td>${cells}<td class="nowrap top"><button type="button" class="btn-link element-table-remove">Remove</button></td></tr>`;
    })
    .join('');
  const head = columns.map((column) => `<th>${esc(column.label)}</th>`).join('');
  const cols = columns.map(() => '<col />').join('');
  return `<div class="table-forms-separator"><table class="table-forms" data-field-type="set" data-field-name="${esc(
    group.path ?? '',
  )}"><colgroup><col style="width: 20px" />${cols}<col /></colgroup><thead><tr><th></th>${head}<th></th></tr></thead><tbody>${body}<tr><td colspan="${
    columns.length + 2
  }"><button type="button" class="btn-link element-table-add">Add</button></td></tr></tbody></table></div>`;
}

function renderTable(row: FormRow, values: Record<string, FormValue>): string {
  const records = recordsOf(row.path === null ? undefined : values[row.path]);
  const columns = row.columns ?? [];
  const nestedColumns = columns.filter(hasNestedColumns);
  const expandable = nestedColumns.length > 0;
  const detailsColspan = columns.length + (expandable ? 3 : 2);
  const body = records
    .map((record, index) => {
      const cells = columns
        .map((column) => {
          if (hasNestedColumns(column)) {
            return '<td></td>';
          }
          if (column.visibleIf !== undefined && !evaluateVisible(column.visibleIf, record)) {
            return '<td></td>';
          }
          return renderCell(column, record);
        })
        .join('');
      const summary = `<tr class="form_row"><td class="td-drag-icon"><div class="drag-icon"></div></td>${cells}${
        expandable
          ? `<td class="nowrap top"><button type="button" class="btn-icon icon-pencil" aria-expanded="false" aria-controls="details-${esc(
              row.id,
            )}-${index}" data-expand-target="details-${esc(row.id)}-${index}" aria-label="Edit"></button></td>`
          : ''
      }<td class="nowrap top"><button type="button" class="btn-link element-table-remove">Remove</button></td></tr>`;
      if (!expandable) {
        return summary;
      }
      const details = nestedColumns
        .map(
          (group) =>
            `<div class="nested-table-block"><div class="nested-table-label">${esc(
              group.label,
            )}</div>${renderNestedTable(group, record)}</div>`,
        )
        .join('');
      return `${summary}<tr class="form_row-details" id="details-${esc(row.id)}-${index}" hidden><td colspan="${detailsColspan}">${details}</td></tr>`;
    })
    .join('');
  const head = columns.map((column) => `<th>${esc(column.label)}</th>`).join('');
  const cols = columns.map(() => '<col />').join('');
  return `<div class="table-forms-separator"><table class="table-forms" data-field-type="set" data-field-name="${esc(
    row.path ?? row.id,
  )}"><colgroup><col style="width: 20px" />${cols}${expandable ? '<col />' : ''}<col /></colgroup><thead><tr><th></th>${head}${
    expandable ? '<th></th>' : ''
  }<th></th></tr></thead><tbody>${body}<tr><td colspan="${detailsColspan}"><button type="button" class="btn-link element-table-add">Add</button></td></tr></tbody></table></div>`;
}

/**
 * D1c: шаги препроцессинга – повторение `ul.preprocessing-list` из
 * `ui/app/partials/item.edit.preprocessing.tab.php`: карточка шага
 * (`.preprocessing-step`: drag, `.step-name` select типа, `.step-parameters`,
 * `.step-on-fail` чекбокс, `.step-action` Remove) + блок `.on-fail-options`
 * (Custom on fail select + параметры), который раскрывается на месте по
 * чекбоксу (CSS `:has()`, без диалога). Кнопки Test/Test all steps не
 * показываются (правило D1). Шапка списка скрыта при 0 шагов, Add disabled –
 * как в эталоне `docs/ui-reference/item-Preprocessing.html`.
 */
function renderStepList(row: FormRow, values: Record<string, FormValue>): string {
  const records = recordsOf(row.path === null ? undefined : values[row.path]);
  const columns = row.columns ?? [];
  const byPath = (path: string): TableColumn | undefined =>
    columns.find((column) => column.path === path);
  const typeColumn = byPath('type');
  const parametersColumn = byPath('parameters');
  const failColumn = byPath('error_handler');
  const failParamsColumn = byPath('error_handler_params');
  const otherColumns = columns.filter(
    (column) =>
      column !== typeColumn &&
      column !== parametersColumn &&
      column !== failColumn &&
      column !== failParamsColumn,
  );

  const steps = records
    .map((record, index) => {
      const failValue = scalarOf(
        failColumn === undefined ? undefined : record[failColumn.path ?? ''],
      );
      const onFail = failValue !== '' && failValue !== '0' && failValue !== 'ORIGINAL_ERROR';
      const cell = (column: TableColumn | undefined, id?: string): string =>
        column === undefined ? '' : renderCellControl(column, record, id);
      return (
        `<li class="preprocessing-list-item" data-step="${index}">` +
        `<div class="preprocessing-step">` +
        `<div class="drag-icon"></div>` +
        `<div class="list-numbered-item step-name">${cell(typeColumn)}</div>` +
        `<div class="step-parameters">${cell(parametersColumn)}${otherColumns
          .map((column) => cell(column))
          .join('')}</div>` +
        `<div class="step-on-fail"><input type="checkbox" id="preprocessing_${index}_on_fail" name="preprocessing[${index}][on_fail]" class="checkbox-radio" value="1"${
          onFail ? ' checked="checked"' : ''
        } /><label for="preprocessing_${index}_on_fail"><span></span></label></div>` +
        `<div class="step-action"><button type="button" class="btn-link element-table-remove">Remove</button></div>` +
        `</div>` +
        `<div class="on-fail-options">` +
        `<label for="preprocessing-${index}-error-handler">Custom on fail</label>${cell(
          failColumn,
          `preprocessing-${index}-error-handler`,
        )}${cell(failParamsColumn)}` +
        `</div>` +
        `</li>`
      );
    })
    .join('');

  const head =
    '<li class="preprocessing-list-head"' +
    (records.length === 0 ? ' style="display: none;"' : '') +
    '><div class="step-name">Name</div><div class="step-parameters">Parameters</div>' +
    '<div class="step-on-fail" title="Custom on fail">Custom on fail</div>' +
    '<div class="step-action">Actions</div></li>';
  const foot =
    '<li class="preprocessing-list-foot"><div class="step-action">' +
    `<button type="button" class="btn-link element-table-add"${records.length === 0 ? ' disabled=""' : ''}>Add</button>` +
    '</div></li>';

  return `<ul id="${esc(row.id)}" class="preprocessing-list list-numbered" data-field-type="set" data-field-name="${esc(
    row.path ?? row.id,
  )}">${head}${steps}${foot}</ul>`;
}

function renderControl(
  row: FormRow,
  values: Record<string, FormValue>,
  opts: RenderOptions,
): string {
  switch (row.control) {
    case 'textarea':
      return renderTextLike(row, values, 'textarea');
    case 'select':
      return renderSelect(row, values, opts);
    case 'radio':
      return renderRadio(row, values);
    case 'checkbox':
      return renderCheckbox(row, values);
    case 'number':
      return renderTextLike(row, values, 'number');
    case 'table':
      return isStepListRow(row) ? renderStepList(row, values) : renderTable(row, values);
    case 'code':
      return renderTextLike(row, values, 'textarea');
    default:
      return renderTextLike(row, values, 'text');
  }
}

function renderRow(row: FormRow, values: Record<string, FormValue>, opts: RenderOptions): string {
  const labelAttrs = row.control === 'table' || row.path === null ? '' : ` for="${esc(row.id)}"`;
  const labelClass = row.required === true ? ' class="form-label-asterisk"' : '';
  const label = `<label${labelAttrs}${labelClass}${
    row.control === 'radio' ? ` id="${esc(row.id)}-label"` : ''
  }>${esc(row.label)}</label>`;
  if (row.path === null) {
    return label;
  }
  return `${label}<div class="form-field" id="${esc(row.id)}-field">${renderControl(
    row,
    values,
    opts,
  )}</div>`;
}

/**
 * HTML формы: контейнер вкладок (`.table-forms-container` → `.ui-tabs-nav` +
 * `.ui-tabs-panel` → `.form-grid`), строки в порядке раскладки, видимые по
 * `visibleIf`/`since`. Секции без подписи (все текущие раскладки); подписи
 * секций (`FormSection.label !== null`) не рендерятся – в раскладках F1 их нет.
 */
export function renderFormHtml(
  layout: FormLayout,
  values: Record<string, FormValue>,
  opts: RenderOptions = {},
): string {
  const nav = layout.tabs
    .map(
      (tab, index) =>
        `<li role="tab" class="ui-tabs-tab${index === 0 ? ' ui-tabs-active' : ''}" aria-controls="${esc(
          tab.id,
        )}" aria-expanded="${index === 0}"><a id="tab-${esc(
          tab.id,
        )}" href="#${esc(tab.id)}" class="ui-tabs-anchor" aria-selected="${index === 0}">${esc(
          tab.label,
        )}</a></li>`,
    )
    .join('');
  const panels = layout.tabs
    .map((tab, index) => {
      const grid = tab.sections
        .flatMap((section) => section.rows)
        .filter((row) => rowVisible(row, values, opts))
        .map((row) => renderRow(row, values, opts))
        .join('');
      return `<div id="${esc(
        tab.id,
      )}" class="ui-tabs-panel" role="tabpanel" aria-hidden="${index === 0 ? 'false' : 'true'}" aria-labelledby="tab-${esc(
        tab.id,
      )}"><div class="form-grid">${grid}</div></div>`;
    })
    .join('');
  return `<div class="table-forms-container"><ul class="ui-tabs-nav" role="tablist">${nav}</ul>${panels}</div>`;
}
