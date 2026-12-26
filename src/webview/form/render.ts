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
 * Не часть D1c (записано в `docs/handoff/D1c.md`): опции select'ов берутся
 * только из раскладки/`opts.options` (пустые опции – запрос в
 * `docs/handoff/D1-requests.md`); подключение раскрывающихся карточек
 * overrides ждёт раскладку discovery-rule (F1).
 *
 * H2: поля с вложенным кодом (`control: code`, `posts` при `post_type:
 * JSON`, `parameters` шагов JAVASCRIPT) рисуются плейсхолдером
 * `.zbx-code-field` (textarea-фолбэк + контейнер редактора + кнопка
 * «Открыть крупно»); CodeMirror монтируется в webview (`editors.ts`),
 * язык поля – `codeLang.ts`.
 */
import { telemetryColumns, telemetryOperators } from '../../core/forms/telemetry';
import { parseDelay, type CustomInterval } from './intervals';
import type {
  FormLayout,
  FormOption,
  FormRow,
  FormValue,
  OptionSource,
  TableColumn,
} from '../../../docs/contracts/view';
import { evaluateVisible } from '../../core/forms/visibility';
import { formulaPreview, nextLabel } from '../../core/forms/overrides';
import { codeLanguageFor, stepCodeLanguage, type CodeLanguage } from './codeLang';
import {
  STEP_SPECS,
  fieldVisible,
  stepParams,
  stepSupportsOnFail,
  type StepField,
  type StepSpec,
} from '../../core/forms/preprocessing';

export interface RenderOptions {
  /** Разрешённые опции строк с `optionSource` (id строки → список). */
  options?: Record<string, FormOption[]>;
  /** Версия файла Zabbix (строки `since` старше версии скрыты). */
  version?: string;
  /** Активная вкладка (id вкладки раскладки); нет такой – первая. */
  activeTab?: string;
}

/**
 * H2: ширины полей – классами, а не инлайн-стилями: строгий CSP
 * (properties.ts) блокирует атрибуты `style`. Ширины те же, что в Zabbix
 * (`ZBX_TEXTAREA_*_WIDTH`, решение D1a) – значения в `zbx-form.css`.
 */
const widthClass = (row: FormRow): string =>
  row.width === undefined ? '' : ` zbx-width-${row.width}`;

/** Ширина отдельным атрибутом class (для элементов без своего class). */
const widthAttr = (row: FormRow): string =>
  row.width === undefined ? '' : ` class="zbx-width-${row.width}"`;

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

/**
 * Заготовка новой записи для Add (`data-seed`): обязательные текстовые
 * колонки – пустой строкой (ключ сразу виден в файле и валидатор подсветит
 * пустое значение). Для списка шагов – первый вариант типа шага.
 */
const seedOf = (columns: TableColumn[], stepList = false): string => {
  const seed: Record<string, string> = {};
  for (const column of columns) {
    if (column.path === null || column.columns !== undefined) continue;
    if (column.required === true && column.control !== 'select') seed[column.path] = '';
    // Колонка с умолчанием пишется сразу: запись не должна быть пустой `{}`.
    if (column.defaultValue !== undefined && column.path === 'operationobject') {
      seed[column.path] = column.defaultValue;
    }
    if (stepList && column.path === 'type' && column.options?.[0] !== undefined) {
      seed[column.path] = column.options[0].value;
    }
  }
  return esc(JSON.stringify(seed));
};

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

/** Скаляр значения формы → текст (webview синхронизирует контролы тем же). */
export const scalarOf = (value: FormValue | undefined | null): string =>
  value === undefined || value === null ? '' : typeof value === 'string' ? value : String(value);

/** Версия `version` не старше `since` (сравнение major.minor). */
const versionAtLeast = (since: string, version: string): boolean => {
  const [sm, ss = 0] = since.split('.').map(Number);
  const [vm, vs = 0] = version.split('.').map(Number);
  return vm > sm || (vm === sm && vs >= ss);
};

/**
 * `<option>`-ы списка: варианты, которых в версии файла нет (`since`),
 * пропускаются; подряд идущие варианты с одной `group` – в `<optgroup>`
 * (подкатегории выпадающего списка, как в Zabbix).
 */
function optionsHtml(options: FormOption[], current: string, version?: string): string {
  let out = '';
  let group: string | undefined;
  let open = false;
  for (const option of options) {
    if (
      option.since !== undefined &&
      version !== undefined &&
      !versionAtLeast(option.since, version)
    ) {
      continue;
    }
    if (option.group !== group) {
      if (open) out += '</optgroup>';
      open = false;
      group = option.group;
      if (group !== undefined) {
        out += `<optgroup label="${esc(group)}">`;
        open = true;
      }
    }
    out += `<option value="${esc(option.value)}"${option.value === current ? ' selected="selected"' : ''}>${esc(
      option.label,
    )}</option>`;
  }
  if (open) out += '</optgroup>';
  // Введённое вручную значение: отдельный вариант, чтобы список его не подменил.
  if (current !== '' && !options.some((option) => option.value === current)) {
    out += `<option value="${esc(current)}" selected="selected">${esc(current)}</option>`;
  }
  return out;
}

/**
 * Значения с подставленными умолчаниями строк (`defaultValue`) для
 * вычисления `visibleIf`: ключа `type` в файле нет – это ZABBIX_PASSIVE,
 * и поля этого типа (delay, timeout…) должны быть видны.
 */
export function effectiveValues(
  layout: FormLayout,
  values: Record<string, FormValue>,
): Record<string, FormValue> {
  let out = values;
  for (const tab of layout.tabs) {
    for (const section of tab.sections) {
      for (const row of section.rows) {
        if (row.path === null || row.defaultValue === undefined) continue;
        // У одного пути несколько строк (authtype HTTP и SSH): умолчание даёт только видимая.
        if (!rowVisible(row, out, {})) continue;
        if (row.control === 'checkbox' || out[row.path] !== undefined) continue;
        if (out === values) out = { ...values };
        out[row.path] = row.defaultValue;
      }
    }
  }
  return out;
}

const rowVisible = (
  row: FormRow,
  values: Record<string, FormValue>,
  opts: RenderOptions,
): boolean => {
  if (
    row.path?.endsWith('filter.evaltype') === true &&
    values[row.path] !== 'FORMULA' &&
    recordsOf(values[row.path.replace(/evaltype$/, 'conditions')]).length < 2
  ) {
    return false;
  }
  if (
    row.since !== undefined &&
    opts.version !== undefined &&
    !versionAtLeast(row.since, opts.version)
  ) {
    return false;
  }
  return row.visibleIf === undefined || evaluateVisible(row.visibleIf, values);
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
    `<div class="multiselect${widthClass(row)}" role="application" data-field-type="multiselect" data-option-source="${esc(
      row.optionSource?.kind ?? '',
    )}">` +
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
  const raw = row.path === null ? undefined : values[row.path];
  const current = raw === undefined ? (row.defaultValue ?? '') : scalarOf(raw);
  const options = optionsHtml(optionsOf(row, opts), current, opts.version);
  const required = row.required === true ? ' aria-required="true"' : '';
  return `<select id="${esc(row.id)}" name="${esc(row.path ?? row.id)}"${required}${widthAttr(
    row,
  )}>${options}</select>`;
}

function renderRadio(row: FormRow, values: Record<string, FormValue>): string {
  const raw = row.path === null ? undefined : values[row.path];
  const current = raw === undefined ? (row.defaultValue ?? '') : scalarOf(raw);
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

/**
 * Состояние чекбокса по значению в файле. Нет ключа – действует значение по
 * умолчанию Zabbix (`defaultValue`): экспорт не пишет `status: ENABLED`,
 * поэтому шаблон без `status` – включённый объект.
 */
export const isChecked = (row: FormRow, value: FormValue | undefined): boolean => {
  const checkedValue = row.checkedValue ?? 'YES';
  return value === undefined
    ? row.defaultValue !== undefined && row.defaultValue === checkedValue
    : scalarOf(value) === checkedValue;
};

function renderCheckbox(row: FormRow, values: Record<string, FormValue>): string {
  const value = row.path === null ? undefined : values[row.path];
  const checked = isChecked(row, value);
  return `<input type="checkbox" id="${esc(row.id)}" name="${esc(row.path ?? row.id)}" class="checkbox-radio" value="${esc(
    row.checkedValue ?? '1',
  )}"${checked ? ' checked="checked"' : ''} /><label for="${esc(row.id)}"><span></span></label>`;
}

function renderTextLike(row: FormRow, values: Record<string, FormValue>, tag: string): string {
  let raw = row.path === null ? undefined : values[row.path];
  // Visible name, равное имени шаблона, не показываем (как в Zabbix).
  if (row.id === 'visible_name' && raw === values['template']) raw = undefined;
  const value = esc(raw === undefined ? (row.defaultValue ?? '') : scalarOf(raw));
  const required = row.required === true ? ' aria-required="true"' : '';
  if (tag === 'textarea') {
    return `<textarea id="${esc(row.id)}" name="${esc(row.path ?? row.id)}" rows="7"${required}${widthAttr(
      row,
    )}>${value}</textarea>`;
  }
  return `<input type="${tag}" id="${esc(row.id)}" name="${esc(row.path ?? row.id)}" value="${value}"${required}${widthAttr(
    row,
  )} />`;
}

/** Однострочные по смыслу поля, растущие вниз, если текст не помещается. */
const GROWING = new Set(['macro', 'value', 'description', 'name', 'expression', 'recovery_expression', 'newvalue']);

/** Контрол ячейки таблицы без обёртки `<td>` (используется и в шагах). */
function renderCellControl(
  column: TableColumn,
  record: Record<string, FormValue>,
  context: Record<string, FormValue>,
  id?: string,
  version?: string,
): string {
  const raw = column.path === null ? undefined : lookup(record, column.path);
  const value = Array.isArray(raw) ? raw.map((item) => scalarOf(item as FormValue)).join('\n') : scalarOf(raw);
  // Список из нескольких значений (`parameters` шага) одним полем без потерь
  // не отредактировать – показываем только для чтения, правка – в тексте.
  const readonly =
    Array.isArray(raw) && raw.length > 1
      ? ' readonly="" title="Multiple values – edit them in the file text"'
      : '';
  const required = column.required === true ? ' aria-required="true"' : '';
  const idAttr = id === undefined ? '' : ` id="${esc(id)}"`;
  switch (column.control) {
    case 'checkbox': {
      const on = column.checkedValue ?? 'YES';
      return `<input type="checkbox" name="${esc(column.path ?? '')}"${idAttr} value="${esc(on)}" data-cell-check=""${
        value === on ? ' checked="checked"' : ''
      } />`;
    }
    case 'select': {
      const current = value === '' ? (column.defaultValue ?? '') : value;
      const options = optionsHtml(column.telemetry ? telemetryOptions(column, context) : (column.options ?? []), current, version);
      return `<select name="${esc(column.path ?? '')}"${idAttr}${required}>${options}</select>`;
    }
    case 'number':
      return `<input type="number" name="${esc(column.path ?? '')}"${idAttr} value="${esc(
        value,
      )}"${required}${readonly} />`;
    case 'textarea':
      return `<textarea name="${esc(column.path ?? '')}"${idAttr} rows="3"${required}>${esc(
        value,
      )}</textarea>`;
    default:
      if (GROWING.has(column.path ?? '')) {
        return `<textarea name="${esc(column.path ?? '')}"${idAttr} rows="1"${required}${readonly} class="zbx-width-full zbx-grow">${esc(
          value.replace(/\n/g, ' | '),
        )}</textarea>`;
      }
      return `<input type="text" name="${esc(column.path ?? '')}"${idAttr} value="${esc(
        value.replace(/\n/g, ' | '),
      )}"${required}${readonly} class="zbx-width-full" />`;
  }
}

/** Опции select телеметрии по значениям формы и записи. */
function telemetryOptions(column: TableColumn, context: Record<string, FormValue>): FormOption[] {
  if (column.telemetry === 'operator') return telemetryOperators(scalarOf(context['column']));
  const names = telemetryColumns(
    column.telemetry!,
    scalarOf(context['query.signal_type'] ?? 'TRACES'),
    scalarOf(context['query.metric_point_type'] ?? 'SUM'),
  );
  const options = names.map((n) => ({ value: n, label: n }));
  return context[column.path!] ? options : [{ value: '', label: '—' }, ...options];
}

/** Метка условия формулы: назначается автоматически, в форме не редактируется. */
function labelCell(records: Record<string, FormValue>[], index: number): string {
  const used = new Set(records.map((r) => scalarOf(r['formulaid'])));
  let shown = '';
  for (let i = 0; i <= index; i++) {
    shown = scalarOf(records[i]?.['formulaid']);
    if (!shown) used.add((shown = nextLabel(used)));
  }
  const stored = scalarOf(records[index]?.['formulaid']);
  return `<td class="zbx-formulaid">${esc(shown)}<input type="hidden" name="formulaid" value="${esc(stored)}" /></td>`;
}

function renderCell(
  column: TableColumn,
  record: Record<string, FormValue>,
  context: Record<string, FormValue>,
): string {
  return `<td>${renderCellControl(column, record, context)}</td>`;
}

/** Поле формулы рядом с типом расчёта `evaltypePath`: активно только при `FORMULA`. */
function formulaInput(
  path: string,
  value: string,
  evaltypePath: string,
  evaltype: string,
  conditions: Record<string, FormValue>[],
): string {
  if (evaltype !== 'FORMULA') {
    return `<output class="zbx-formula-preview">${esc(formulaPreview(evaltype || 'AND_OR', conditions))}</output>`;
  }
  return `<input type="text" name="${esc(path)}" value="${esc(value)}" placeholder="A or (B and C) ..." aria-label="Custom expression" data-formula-of="${esc(
    evaltypePath,
)}" />`;
}

/** Значения записи по путям колонок (с умолчаниями) – для `visibleIf`. */
function contextOf(
  columns: TableColumn[],
  record: Record<string, FormValue>,
  parent: Record<string, FormValue>,
): Record<string, FormValue> {
  const out = { ...parent };
  for (const column of columns) {
    if (column.path === null) continue;
    const value = lookup(record, column.path) ?? column.defaultValue;
    if (value !== undefined) out[column.path] = value;
  }
  return out;
}

const columnVisible = (column: TableColumn, context: Record<string, FormValue>): boolean =>
  column.visibleIf === undefined || evaluateVisible(column.visibleIf, context);

/**
 * Таблица записей. Колонки с вложенными колонками (фильтр и операции override,
 * теги операции) идут строкой `form_row-details` под записью: на верхнем уровне
 * она раскрывается кнопкой, глубже видна сразу. `idBase` делает id уникальными.
 * `parent` – значения внешней записи, от которых зависит видимость колонок.
 */
function renderRecords(
  name: string,
  columns: TableColumn[],
  records: Record<string, FormValue>[],
  idBase: string,
  parent: Record<string, FormValue>,
  top: boolean,
): string {
  const flat = columns.filter((column) => !hasNestedColumns(column) && !column.inDetails);
  const fields = columns.filter((column) => column.inDetails);
  const groups = columns.filter(hasNestedColumns);
  const expandable = top && groups.length > 0;
  // Пустая таблица показывает строку для ввода; в файл она попадает после правки.
  const blank =
    records.length === 0 && ((top && groups.length === 0) || name === 'filter.conditions');
  const arrows = flat.filter((column) => column.path === 'newvalue').length;
  const colspan = flat.length + arrows + (expandable ? 3 : 2);
  const arrow = (column: TableColumn, html: string): string => (column.path === 'newvalue' ? html : '');

  if (name === 'operations' && columns.some((c) => c.path === 'operationobject' && c.options))
    return renderOperations(columns, records, idBase, parent);

  const body = (blank ? [{}] : records)
    .map((record: Record<string, FormValue>, index) => {
      const context = contextOf(columns, record, parent);
      const cells = flat
        .map((column) =>
          columnVisible(column, context)
            ? column.path === 'formulaid'
              ? labelCell(records, index)
              : arrow(column, '<td class="zbx-arrow">⇒</td>') + renderCell(column, record, context)
            : '<td></td>',
        )
        .join('');
      const id = `${idBase}-${index}`;
      const toggle = expandable
        ? `<td class="nowrap top zbx-expand"><button type="button" class="btn-icon icon-pencil" aria-expanded="false" aria-controls="details-${esc(
            id,
          )}" data-expand-target="details-${esc(id)}" aria-label="Edit"></button></td>`
        : '';
      const summary = `<tr class="form_row"${blank ? ' data-blank=""' : ''}><td class="td-drag-icon"><div class="drag-icon"></div></td>${cells}${toggle}<td class="nowrap top"><button type="button" class="btn-link element-table-remove">Remove</button></td></tr>`;
      const settings = fields
        .filter(
          (column) =>
            !column.joinPrevious &&
            columnVisible(column, context) &&
            (column.needsSeveral === undefined ||
              recordsOf(lookup(record, column.needsSeveral)).length > 1 ||
              context[column.path!] === 'FORMULA'),
        )
        .map((column) => {
          const next = fields[fields.indexOf(column) + 1];
          const joined = next?.joinPrevious
            ? formulaInput(
                next.path!,
                scalarOf(lookup(record, next.path!)),
                column.path!,
                scalarOf(context[column.path!]),
                recordsOf(lookup(record, column.needsSeveral ?? '')),
              )
            : '';
          return `<div class="nested-table-block zbx-inline-pair"><div class="nested-table-label">${esc(column.label)}</div>${renderCellControl(column, record, context)}${joined}</div>`;
        })
        .join('');
      const nested = groups
        .filter((group) => columnVisible(group, context))
        .map((group) => {
          const path = group.path ?? '';
          return `<div class="nested-table-block"><div class="nested-table-label">${esc(
            group.label,
          )}</div>${renderRecords(path, group.columns!, recordsOf(lookup(record, path)), `${id}-${path}`, context, false)}</div>`;
        })
        .join('');
      const blocks = settings + nested;
      if (blocks === '') return summary;
      return `${summary}<tr class="form_row-details" id="details-${esc(id)}"${
        top ? ' hidden' : ''
      }><td colspan="${colspan}">${blocks}</td></tr>`;
    })
    .join('');
  const head = flat.map((column) => `${arrow(column, '<th></th>')}<th>${esc(column.label)}</th>`).join('');
  const cols = flat.map((column) => `${arrow(column, '<col />')}<col />`).join('');
  return `<div class="table-forms-separator"><table class="table-forms" data-field-type="set" data-field-name="${esc(
    name,
  )}" data-seed="${seedOf(columns)}"><colgroup><col class="zbx-col-drag" />${cols}${expandable ? '<col />' : ''}<col /></colgroup><thead><tr><th></th>${head}${
    expandable ? '<th></th>' : ''
  }<th></th></tr></thead><tbody>${body}<tr><td colspan="${colspan}"><button type="button" class="btn-link element-table-add">Add</button></td></tr></tbody></table></div>`;
}

/** Значение, которое получает поле при включении переопределения. */
const OVERRIDE_DEFAULTS: Record<string, string> = {
  status: 'ENABLED',
  discover: 'DISCOVER',
  severity: 'NOT_CLASSIFIED',
  delay: '1m',
  history: '31d',
  trends: '365d',
  inventory_mode: 'DISABLED',
};

/**
 * Поле операции как `CVisibilityBox` в popup.lldoperation.php: чекбокс, без
 * него «Original», с ним – кнопки или поля Zabbix.
 */
function renderOverride(
  column: TableColumn,
  record: Record<string, FormValue>,
  context: Record<string, FormValue>,
  id: string,
): string {
  const path = column.path!;
  const list = column.columns !== undefined;
  const value = scalarOf(record[path]);
  const on = list ? recordsOf(record[path]).length > 0 : record[path] !== undefined;
  const first = list ? column.columns![0]!.path! : '';
  const seed = list ? JSON.stringify([{ [first]: '' }]) : OVERRIDE_DEFAULTS[path]!;
  const box = `<input type="checkbox" class="checkbox-radio" id="${esc(id)}-on" name="override:${path}" data-override="${path}" data-default="${esc(seed)}" aria-label="Override ${esc(column.label)}"${on ? ' checked="checked"' : ''} /><label for="${esc(id)}-on"><span></span></label>`;
  if (!on) return `${box}<span class="zbx-original">Original</span>`;
  const buttons = (options: FormOption[]): string =>
    `<ul class="radio-list-control${path === 'severity' ? ' zbx-severity' : ''}" data-field-type="radio-list">${options
      .map(
        (o, i) =>
          `<li><input type="radio" id="${esc(id)}-${i}" name="op:${esc(id)}" data-leaf="${path}" value="${esc(o.value)}"${
            o.value === value ? ' checked="checked"' : ''
          } /><label for="${esc(id)}-${i}">${esc(o.label)}</label></li>`,
      )
      .join('')}</ul>`;
  let body: string;
  if (list) {
    body = renderRecords(path, column.columns!, recordsOf(record[path]), id, context, false);
  } else if (column.options !== undefined) {
    body = buttons(column.options.filter((o) => o.value !== ''));
  } else if (path === 'history' || path === 'trends') {
    const off = value === '0';
    body = buttons([
      { value: '0', label: 'Do not store' },
      { value: off ? OVERRIDE_DEFAULTS[path]! : value, label: 'Store up to' },
    ]);
    if (!off) body += `<input type="text" name="${path}" value="${esc(value)}" aria-label="${esc(column.label)}" />`;
  } else {
    const { main, custom } = parseDelay(value);
    body = `<div data-interval-box=""><input type="hidden" name="delay" value="${esc(value)}" /><input type="text" data-int-main="" aria-label="Delay" value="${esc(main)}" /><div>Custom intervals</div><table class="zbx-intervals"><thead><tr><th>Type</th><th>Interval</th><th>Period</th><th>Action</th></tr></thead><tbody>${(custom.length > 0 ? custom : [BLANK_INTERVAL]).map(renderIntervalRow).join('')}</tbody></table><button type="button" class="btn-link js-int-add">Add</button></div>`;
  }
  return `${box}<div class="zbx-override-body">${body}</div>`;
}

/**
 * Операции override как в Zabbix: всегда развёрнутая
 * форма (Object, Condition, переопределяемые поля).
 */
function renderOperations(
  columns: TableColumn[],
  records: Record<string, FormValue>[],
  idBase: string,
  parent: Record<string, FormValue>,
): string {
  const body = records
    .map((record, index) => {
      const context = contextOf(columns, record, parent);
      const id = `${idBase}-${index}`;
      const cell = (column: TableColumn): string => renderCellControl(column, record, context);
      const rows = columns
        .filter((column) => column.path !== 'value' && columnVisible(column, context))
        .map((column) => {
          const path = column.path!;
          const label = `<div class="nested-table-label">${esc(column.label)}</div>`;
          if (path === 'operationobject') return `${label}<div>${cell(column)}</div>`;
          if (path === 'operator') {
            const value = columns.find((c) => c.path === 'value')!;
            return `${label}<div class="zbx-inline-pair">${cell(column)}${cell(value)}</div>`;
          }
          return `${label}<div class="zbx-override">${renderOverride(column, record, context, `${id}-${path}`)}</div>`;
        })
        .join('');
      return `<tr class="form_row zbx-op-separator"><td colspan="2"></td></tr><tr class="form_row-details"><td><div class="zbx-op-form">${rows}</div></td><td class="nowrap top"><button type="button" class="btn-link element-table-remove">Remove</button></td></tr>`;
    })
    .join('');
  return `<div class="table-forms-separator"><table class="table-forms zbx-operations" data-field-type="set" data-field-name="operations" data-seed="${seedOf(columns)}"><tbody>${body}<tr><td colspan="2"><button type="button" class="btn-link element-table-add">Add</button></td></tr></tbody></table></div>`;
}

function renderTable(row: FormRow, values: Record<string, FormValue>): string {
  const stored = recordsOf(row.path === null ? undefined : values[row.path]);
  return renderRecords(row.path ?? row.id, row.columns ?? [], stored, row.id, values, true);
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
/** Имя контрола параметра шага: `parameters[N]` (webview пишет в `parameters[N]` записи). */
const paramName = (index: number): string => `parameters[${index}]`;

/** Контрол одного поля параметров шага (значение – `parameters[index]`). */
function renderStepField(
  field: StepField,
  index: number,
  value: string,
  record: Record<string, FormValue>,
  domId: string,
  version?: string,
): string {
  const name = esc(paramName(index));
  const label = esc(field.label);
  const width = field.width === undefined ? '' : ` zbx-step-w-${field.width}`;
  switch (field.kind) {
    case 'select':
      return `<select name="${name}" aria-label="${label}" class="zbx-step-field${width}">${optionsHtml(
        field.options ?? [],
        value,
        version,
      )}</select>`;
    case 'checkbox':
      return `<span class="zbx-step-check"><input type="checkbox" id="${esc(domId)}" name="${name}" value="1" class="checkbox-radio"${
        value === '1' ? ' checked="checked"' : ''
      } /><label for="${esc(domId)}"><span></span>${label}</label></span>`;
    case 'code':
      // Как multilineinput в Zabbix: поле на 3 строки, правится прямо в нём;
      // кнопка Edit открывает скрипт в отдельной вкладке редактора VS Code.
      return `<div class="multilineinput-control"><div class="zbx-code-field zbx-code-field-cell" data-path="parameters" data-lang="javascript"><textarea name="${name}" rows="3" placeholder="script" aria-label="${label}" class="zbx-step-field">${esc(
        value,
      )}</textarea><div class="zbx-code-editor"></div></div><button type="button" class="btn-icon icon-pencil js-script-edit">Edit</button></div>`;
    default:
      return `<input type="text" name="${name}" value="${esc(value)}" placeholder="${esc(
        field.placeholder ?? '',
      )}" aria-label="${label}" class="zbx-step-field${width}" />`;
  }
}

/**
 * Поля параметров шага по типу (как в Zabbix: у каждого типа свой набор;
 * у типов без параметров полей нет). SNMP walk to JSON – повторяющиеся
 * группы «имя / префикс OID / формат» с Add и Remove.
 */
function renderStepParams(
  spec: StepSpec,
  record: Record<string, FormValue>,
  step: number,
  version?: string,
): string {
  const params = stepParams(record);
  if (spec.repeat !== true) {
    return spec.fields
      .map((field, i) =>
        fieldVisible(field, params)
          ? renderStepField(field, i, params[i] ?? '', record, `preprocessing_${step}_param_${i}`, version)
          : '',
      )
      .join('');
  }
  const size = spec.fields.length;
  const groups = Math.max(1, Math.ceil(params.length / size));
  const rows = Array.from({ length: groups }, (_, k) => {
    const cells = spec.fields
      .map((field, i) => renderStepField(
          field,
          k * size + i,
          params[k * size + i] ?? '',
          record,
          `preprocessing_${step}_param_${k * size + i}`,
          version,
        ),
      )
      .join('');
    return `<div class="step-group-row">${cells}<button type="button" class="btn-link step-group-remove" data-group="${k}">Remove</button></div>`;
  }).join('');
  return `<div class="step-group-list">${rows}<button type="button" class="btn-link step-group-add">Add</button></div>`;
}

function renderStepList(
  row: FormRow,
  values: Record<string, FormValue>,
  version?: string,
): string {
  const records = recordsOf(row.path === null ? undefined : values[row.path]);
  const columns = row.columns ?? [];
  const byPath = (path: string): TableColumn | undefined =>
    columns.find((column) => column.path === path);
  const typeColumn = byPath('type');
  const failColumn = byPath('error_handler');
  const failParamsColumn = byPath('error_handler_params');

  const steps = records
    .map((record, index) => {
      const type = scalarOf(record['type']);
      const spec = STEP_SPECS[type];
      const failValue = scalarOf(
        failColumn === undefined ? undefined : record[failColumn.path ?? ''],
      );
      const onFail = failValue !== '' && failValue !== '0' && failValue !== 'ORIGINAL_ERROR';
      const supportsOnFail = stepSupportsOnFail(type);
      const cell = (column: TableColumn | undefined, id?: string): string =>
        column === undefined ? '' : renderCellControl(column, record, record, id, version);
      const failBlock =
        supportsOnFail && failColumn !== undefined
          ? `<div class="on-fail-options">` +
            `<label for="preprocessing-${index}-error-handler">Custom on fail</label>${cell(
              failColumn,
              `preprocessing-${index}-error-handler`,
            )}${failValue === 'DISCARD_VALUE' ? '' : cell(failParamsColumn)}</div>`
          : '';
      const failCheckbox = supportsOnFail
        ? `<input type="checkbox" id="preprocessing_${index}_on_fail" name="preprocessing[${index}][on_fail]" class="checkbox-radio" value="1"${
            onFail ? ' checked="checked"' : ''
          } /><label for="preprocessing_${index}_on_fail"><span></span>Custom on fail</label>`
        : '';
      return (
        `<li class="preprocessing-list-item" data-step="${index}">` +
        `<div class="preprocessing-step">` +
        `<div class="drag-icon"></div>` +
        `<div class="list-numbered-item step-name">${cell(typeColumn)}</div>` +
        `<div class="step-parameters">${spec === undefined ? '' : renderStepParams(spec, record, index, version)}</div>` +
        `<div class="step-on-fail">${failCheckbox}</div>` +
        `<div class="step-action"><button type="button" class="btn-link element-table-remove">Remove</button></div>` +
        `</div>` +
        failBlock +
        `</li>`
      );
    })
    .join('');

  const foot =
    '<li class="preprocessing-list-foot"><div class="step-action">' +
    '<button type="button" class="btn-link element-table-add">Add</button>' +
    '</div></li>';

  return `<ul id="${esc(row.id)}" class="preprocessing-list list-numbered" data-field-type="set" data-field-name="${esc(
    row.path ?? row.id,
  )}" data-seed="${seedOf(columns, true)}">${steps}${foot}</ul>`;
}

/**
 * H2: плейсхолдер редактора кода (webview монтирует CodeMirror в
 * `.zbx-code-editor`, `editors.ts`). textarea – фолбэк без JS и носитель
 * значения для рендерера; кнопка «Открыть крупно» – оверлей с большим
 * редактором того же поля. Ширина – как у остальных полей строки.
 */
function renderCodeField(
  row: FormRow,
  values: Record<string, FormValue>,
  lang: CodeLanguage,
): string {
  const value = esc(scalarOf(row.path === null ? undefined : values[row.path]));
  const required = row.required === true ? ' aria-required="true"' : '';
  const path = row.path ?? row.id;
  return (
    `<div class="zbx-code-field${widthClass(row)}" data-path="${esc(path)}" data-lang="${lang}" data-row="${esc(
      row.id,
    )}">` +
    `<div class="zbx-code-toolbar"><button type="button" class="btn-icon icon-pencil js-field-edit" data-path="${esc(
      path,
    )}" data-lang="${lang}" title="Open in a separate editor">Edit</button></div>` +
    `<textarea class="zbx-code-fallback" id="${esc(row.id)}" name="${esc(path)}" rows="5"${required}>${value}</textarea>` +
    `<div class="zbx-code-editor"></div>` +
    `</div>`
  );
}

/** H2: плейсхолдер редактора в ячейке шага препроцессинга (без кнопки). */
function renderStepCellCode(
  column: TableColumn,
  record: Record<string, FormValue>,
  lang: CodeLanguage,
): string {
  const value = esc(scalarOf(column.path === null ? undefined : record[column.path]));
  return (
    `<div class="zbx-code-field zbx-code-field-cell" data-path="${esc(
      column.path ?? '',
    )}" data-lang="${lang}">` +
    `<textarea class="zbx-code-fallback" name="${esc(column.path ?? '')}" rows="3">${value}</textarea>` +
    `<div class="zbx-code-editor"></div>` +
    `</div>`
  );
}

/** Строки, у которых есть переключатель режима рядом с полем. */
const MODE_LABELS: Record<string, [string, string]> = {
  timeout: ['Global', 'Override'],
  history: ['Do not store', 'Store up to'],
  trends: ['Do not store', 'Store up to'],
};

/** Первый режим (Global / Do not store) выключает поле ввода. */
export const isModeOff = (path: string, value: string): boolean =>
  path === 'timeout' ? value === '' : value === '0';

function renderModeField(row: FormRow, values: Record<string, FormValue>, path: string): string {
  const raw = values[path];
  const def = row.defaultValue ?? '';
  const value = raw === undefined ? def : scalarOf(raw);
  const off = isModeOff(path, value);
  const [offLabel, onLabel] = MODE_LABELS[path]!;
  const offValue = path === 'timeout' ? '' : '0';
  const onValue = path === 'timeout' ? '3s' : def;
  const radio = (index: number, label: string, set: string, checked: boolean): string =>
    `<li><input type="radio" id="${esc(row.id)}_mode${index}" name="zbxmode:${path}" data-mode="${index}" data-set="${esc(set)}"${
      checked ? ' checked="checked"' : ''
    } /><label for="${esc(row.id)}_mode${index}">${label}</label></li>`;
  return (
    `<div class="zbx-mode-field"><ul class="radio-list-control">${radio(0, offLabel, offValue, off)}${radio(1, onLabel, onValue, !off)}</ul>` +
    `<input type="text" id="${esc(row.id)}" name="${path}" data-modal="" value="${esc(off ? '' : value)}"${
      off ? ' disabled=""' : ''
    }${widthAttr(row)} /></div>`
  );
}

/** Поля, открываемые в отдельном редакторе (кроме редакторов кода). */
const EDITABLE_TEXT = new Set(['params', 'posts', 'expression', 'recovery_expression', 'query.filter.formula']);

function renderTextarea(row: FormRow, values: Record<string, FormValue>): string {
  const html = renderTextLike(row, values, 'textarea');
  return row.path !== null && EDITABLE_TEXT.has(row.path)
    ? `<div class="zbx-edit-wrap"><div class="zbx-code-toolbar"><button type="button" class="btn-icon icon-pencil js-field-edit" data-path="${esc(row.path)}" title="Open in a separate editor">Edit</button></div>${html}</div>`
    : html;
}

function renderControl(
  row: FormRow,
  values: Record<string, FormValue>,
  opts: RenderOptions,
): string {
  if (row.path !== null && Object.hasOwn(MODE_LABELS, row.path)) {
    return renderModeField(row, values, row.path);
  }
  if (row.path === 'url' && row.label !== 'Menu entry URL') {
    return (
      renderTextLike(row, values, 'text') +
      '<button type="button" class="btn-link js-url-parse" title="Move the query string to Query fields">Parse</button>'
    );
  }
  if (row.path === 'delay') return renderDelay(row, values);
  switch (row.control) {
    case 'textarea': {
      const lang = codeLanguageFor(row, values);
      return lang === null
        ? renderTextarea(row, values)
        : renderCodeField(row, values, lang);
    }
    case 'select':
      return renderSelect(row, values, opts);
    case 'radio':
      return renderRadio(row, values);
    case 'checkbox':
      return renderCheckbox(row, values);
    case 'number':
      return renderTextLike(row, values, 'number');
    case 'table':
      return isStepListRow(row) ? renderStepList(row, values, opts.version) : renderTable(row, values);
    case 'code': {
      const lang = codeLanguageFor(row, values);
      return lang === null
        ? renderTextarea(row, values)
        : renderCodeField(row, values, lang);
    }
    default:
      return renderTextLike(row, values, 'text');
  }
}

let intervalRowId = 0;

export function renderIntervalRow(item: CustomInterval): string {
  const id = `zbxint-${intervalRowId++}`;
  const type = (scheduling: boolean, text: string): string =>
    `<li><input type="radio" id="${id}-${text}" name="${id}" value="${text}"${
      item.scheduling === scheduling ? ' checked="checked"' : ''
    } /><label for="${id}-${text}">${text}</label></li>`;
  return (
    `<tr><td><ul class="radio-list-control">${type(false, 'Flexible')}${type(true, 'Scheduling')}</ul></td>` +
    `<td><input type="text" data-int="interval" aria-label="Interval" value="${esc(item.interval)}" placeholder="${
      item.scheduling ? 'wd1-5h9-18' : '50s'
    }" /></td>` +
    `<td><input type="text" data-int="period" aria-label="Period" value="${esc(item.period)}" placeholder="1-7,00:00-24:00"${
      item.scheduling ? ' hidden=""' : ''
    } /></td>` +
    '<td><button type="button" class="btn-link js-int-remove">Remove</button></td></tr>'
  );
}

export const BLANK_INTERVAL: CustomInterval = { scheduling: false, interval: '', period: '' };

function renderDelay(row: FormRow, values: Record<string, FormValue>): string {
  const raw = values['delay'];
  const delay = raw === undefined ? (row.defaultValue ?? '') : scalarOf(raw);
  const { main, custom } = parseDelay(delay);
  return (
    `<input type="hidden" name="delay" value="${esc(delay)}" />` +
    `<input type="text" id="${esc(row.id)}" data-int-main="" value="${esc(main)}"${widthAttr(row)} /></div>` +
    '<label>Custom intervals</label><div class="form-field"><table class="zbx-intervals">' +
    '<thead><tr><th>Type</th><th>Interval</th><th>Period</th><th>Action</th></tr></thead>' +
    `<tbody>${(custom.length > 0 ? custom : [BLANK_INTERVAL]).map(renderIntervalRow).join('')}</tbody></table>` +
    '<button type="button" class="btn-link js-int-add">Add</button>'
  );
}

/**
 * Зависимости как в Zabbix: список имён триггеров и Add с выбором из триггеров
 * файла. Выражения (по ним Zabbix различает одноимённые) хранятся скрыто.
 */
function renderDependencies(
  row: FormRow,
  values: Record<string, FormValue>,
  triggers: NonNullable<FormLayout['completions']>['triggers'] = [],
): string {
  const records = recordsOf(values[row.path!]);
  const same = (a: Record<string, FormValue>, t: { name: string; expression: string }): boolean =>
    a['name'] === t.name && a['expression'] === t.expression;
  const body = records
    .map((record) => {
      const hidden = ['name', 'expression', 'recovery_expression']
        .map((key) => `<input type="hidden" name="${key}" value="${esc(scalarOf(record[key]))}" />`)
        .join('');
      return `<tr class="form_row"><td><input type="text" readonly="" class="zbx-width-full" title="${esc(
        scalarOf(record['expression']),
      )}" value="${esc(scalarOf(record['name']))}" />${hidden}</td><td class="nowrap top"><button type="button" class="btn-link element-table-remove">Remove</button></td></tr>`;
    })
    .join('');
  const options = triggers
    .map((t, index) => ({ t, index }))
    .filter(({ t }) => !records.some((r) => same(r, t)))
    .map(({ t, index }) => `<option value="${index}">${esc(t.name)}</option>`)
    .join('');
  return `<div class="table-forms-separator"><table class="table-forms zbx-deps" data-field-type="set" data-field-name="${esc(
    row.path!,
  )}" data-seed="{}"><tbody>${body}<tr><td colspan="2"><select class="zbx-dep-add" aria-label="Add dependency"><option value="" selected="selected">Add dependency…</option>${options}</select></td></tr></tbody></table></div>`;
}

function renderRow(
  row: FormRow,
  values: Record<string, FormValue>,
  opts: RenderOptions,
  joined?: FormRow,
): string {
  const labelAttrs = row.control === 'table' || row.path === null ? '' : ` for="${esc(row.id)}"`;
  const labelClass = row.required === true ? ' class="form-label-asterisk"' : '';
  const label = `<label${labelAttrs}${labelClass}${
    row.control === 'radio' ? ` id="${esc(row.id)}-label"` : ''
  }>${esc(row.label)}</label>`;
  if (row.path === null) {
    return label;
  }
  const formula = joined
    ? formulaInput(
        joined.path!,
        scalarOf(values[joined.path!]),
        row.path,
        scalarOf(values[row.path] ?? row.defaultValue),
        recordsOf(values[row.path.replace(/evaltype$/, 'conditions')]),
      )
    : '';
  return `${label}<div class="form-field${joined ? ' zbx-inline-pair' : ''}" id="${esc(row.id)}-field">${renderControl(
    row,
    values,
    opts,
  )}${formula}${
    row.optionSource?.kind === 'valuemaps'
      ? '<button type="button" class="btn-link js-open-valuemaps" title="Open the Value mapping tab">Value mappings…</button>'
      : ''
  }</div>`;
}

/**
 * H2: id видимых строк (те же условия, что у `renderFormHtml`) – webview
 * сравнивает их между сообщениями `state`: совпал набор – мягкое обновление
 * значений на месте, иначе полная перерисовка.
 */
export function visibleRowIds(
  layout: FormLayout,
  values: Record<string, FormValue>,
  opts: RenderOptions = {},
): string[] {
  const ids: string[] = [];
  const effective = effectiveValues(layout, values);
  for (const tab of layout.tabs) {
    for (const section of tab.sections) {
      for (const row of section.rows) {
        if (rowVisible(row, effective, opts)) ids.push(row.id);
      }
    }
  }
  return ids;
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
  const inVersion = (row: FormRow): boolean =>
    opts.version === undefined ||
    (row.since === undefined || versionAtLeast(row.since, opts.version));
  const tabs = layout.tabs.filter((tab) => tab.sections.some((sec) => sec.rows.some(inVersion)));
  // Вкладки переключаются в webview (`initTabs`); выбранная вкладка
  // переживает полную перерисовку через `opts.activeTab`.
  const activeIndex = Math.max(
    0,
    tabs.findIndex((tab) => tab.id === opts.activeTab),
  );
  const effective = effectiveValues(layout, values);
  const nav = tabs
    .map((tab, index) => {
      const active = index === activeIndex;
      return `<li role="tab" class="ui-tabs-tab${active ? ' ui-tabs-active' : ''}" aria-controls="${esc(
        tab.id,
      )}" aria-expanded="${active}"><a id="tab-${esc(
        tab.id,
      )}" href="#${esc(tab.id)}" class="ui-tabs-anchor" data-tab="${esc(
        tab.id,
      )}" aria-selected="${active}">${esc(tab.label)}</a></li>`;
    })
    .join('');
  const panels = tabs
    .map((tab, index) => {
      const visible = tab.sections
        .flatMap((section) => section.rows)
        .filter((row) => rowVisible(row, effective, opts));
      // Единственная таблица вкладки: подпись повторяет вкладку – место отдаём таблице.
      const solo = visible.length === 1 && visible[0]!.control === 'table' ? ' zbx-solo' : '';
      const grid = visible
        .map((row, i) =>
          row.joinPrevious
            ? ''
            : row.id === 'dependencies'
            ? `<label>${esc(row.label)}</label><div class="form-field" id="${esc(row.id)}-field">${renderDependencies(row, values, layout.completions?.triggers)}</div>`
            : renderRow(row, values, opts, visible[i + 1]?.joinPrevious ? visible[i + 1] : undefined),
        )
        .join('');
      return `<div id="${esc(
        tab.id,
      )}" class="ui-tabs-panel" role="tabpanel" aria-hidden="${index === activeIndex ? 'false' : 'true'}" aria-labelledby="tab-${esc(
        tab.id,
      )}"><div class="form-grid${solo}">${grid}</div></div>`;
    })
    .join('');
  return `<div class="table-forms-container"><ul class="ui-tabs-nav" role="tablist">${nav}</ul>${panels}</div>`;
}
