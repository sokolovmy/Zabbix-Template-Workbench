/**
 * D1b: отрисовка раскладки формы (контракт `view.ts`) в HTML примитивами D1a.
 *
 * Чистая функция: `FormLayout` + значения по путям → HTML-строка. Имена
 * классов – как в эталоне `docs/ui-reference/` (`.form-grid`,
 * `.form-field`, `.ui-tabs-nav`, `.table-forms-separator`,
 * `.element-table-add/remove`…), оформление – только `zbx-form.css`.
 *
 * Видимость строки: `visibleIf` через `evaluateVisible` и `since` (строка
 * скрыта, если версия файла старьше). Строки без `path` – подпись без поля.
 * Все значения и подписи экранируются, поэтому результат безопасен для
 * вставки в webview (правило D1: никакого `innerHTML` с данными файла –
 * рендерер не подставляет данные без экранирования).
 *
 * Не часть D1b (записано в `docs/handoff/D1b.md`): вложенные колонки
 * (`TableColumn.columns`) и диалоги выбора – D1c; `control: code` рисуется
 * textarea (multilineinput Zabbix – задача правок); `optionSource` без
 * разрешённых опций – пустой select (webview заполнит через `options`).
 */
import type {
  FormLayout,
  FormOption,
  FormRow,
  FormValue,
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

function renderSelect(
  row: FormRow,
  values: Record<string, FormValue>,
  opts: RenderOptions,
): string {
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

function renderCell(column: TableColumn, record: Record<string, FormValue>): string {
  const value = scalarOf(column.path === null ? undefined : record[column.path]);
  const required = column.required === true ? ' aria-required="true"' : '';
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
      return `<td><select name="${esc(column.path ?? '')}"${required}>${options}</select></td>`;
    }
    case 'number':
      return `<td><input type="number" name="${esc(column.path ?? '')}" value="${esc(
        value,
      )}"${required} /></td>`;
    case 'textarea':
      return `<td><textarea name="${esc(column.path ?? '')}" rows="3"${required}>${esc(
        value,
      )}</textarea></td>`;
    default:
      return `<td><input type="text" name="${esc(column.path ?? '')}" value="${esc(
        value,
      )}"${required} style="width: 100%" /></td>`;
  }
}

function renderTable(row: FormRow, values: Record<string, FormValue>): string {
  const raw = row.path === null ? undefined : values[row.path];
  const records: Record<string, FormValue>[] = Array.isArray(raw)
    ? (raw as FormValue[]).map((item) =>
        item !== null && typeof item === 'object' && !Array.isArray(item)
          ? (item as Record<string, FormValue>)
          : {},
      )
    : [];
  const columns = row.columns ?? [];
  const body = records
    .map((record) => {
      const cells = columns
        .map((column) => {
          if (column.visibleIf !== undefined && !evaluateVisible(column.visibleIf, record)) {
            return '<td></td>';
          }
          return renderCell(column, record);
        })
        .join('');
      return `<tr class="form_row"><td class="td-drag-icon"><div class="drag-icon"></div></td>${cells}<td class="nowrap top"><button type="button" class="btn-link element-table-remove">Remove</button></td></tr>`;
    })
    .join('');
  const head = columns.map((column) => `<th>${esc(column.label)}</th>`).join('');
  const cols = columns.map(() => '<col />').join('');
  return `<div class="table-forms-separator"><table class="table-forms" data-field-type="set" data-field-name="${esc(
    row.path ?? row.id,
  )}"><colgroup><col style="width: 20px" />${cols}<col /></colgroup><thead><tr><th></th>${head}<th></th></tr></thead><tbody>${body}<tr><td colspan="${
    columns.length + 2
  }"><button type="button" class="btn-link element-table-add">Add</button></td></tr></tbody></table></div>`;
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
      return renderTable(row, values);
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
