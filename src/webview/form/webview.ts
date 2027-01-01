/// <reference lib="dom" />
/**
 * Webview панели «Свойства»: рендер формы по раскладке
 * (контракт, рендерер формы) и обмен сообщениями с extension (контракт
 * `view.ts`).
 *
 * Изменения контролов отправляются сообщением `edit` (путь + значение);
 * extension сразу записывает правку в документ. Набранное в текстовом поле
 * уходит после выхода из поля (или Enter / Ctrl+S).
 * Webview не пишет в документ напрямую и не шлёт `edit` в ответ на `state`
 * (только перерисовка) – циклов синхронизации нет.
 *
 * Поля с вложенным кодом – редакторы CodeMirror (`editors.ts`).
 * Сообщения `state` при том же узле, раскладке и наборе видимых строк
 * обрабатываются мягко: значения контролов и документы редакторов
 * обновляются на месте (программно, без `edit`); иначе – полная
 * перерисовка с монтажом редакторов заново.
 */
import { enhanceTables } from './tableView';
import { suggest, type CompletionData } from '../../core/complete/suggest';
import { ITEM_KEYS, UNITS } from '../../core/complete/values';
import { initSuggest } from './suggest';
import { composeDelay, parseDelay } from './intervals';
import { setSelectOption } from './selectValue';
import {
  BLANK_INTERVAL,
  renderIntervalRow,
  isChecked,
  isModeOff,
  renderFormHtml,
  scalarOf,
  visibleRowIds,
} from './render';
import {
  addRow,
  getPath,
  moveRow,
  recordAt,
  removeRow,
  setCell,
  updateRow,
  type TableLoc,
} from '../../core/form/tableEdit';
import { normalizeOverrides } from '../../core/forms/overrides';
import {
  addStepGroup,
  changeStepType,
  removeStepGroup,
  setStepParam,
  stepParams,
} from '../../core/forms/preprocessing';
import type {
  ExtensionMessage,
  FormLayout,
  FormOption,
  FormRow,
  FormValue,
  OptionSource,
  WebviewMessage,
} from '../../contracts/view';
import {
  bindEnlargeButtons,
  closeEnlargeOverlays,
  destroyCodeEditors,
  mountCodeEditors,
  syncCodeEditors,
  syncOverlayEditors,
  type CodeEditorOptions,
  setCompletionData,
  startFocusedCompletion,
  syncCellEditors,
} from './editors';
import type { EditorView } from '@codemirror/view';

type OptionSourceKind = OptionSource['kind'];
import { layoutRows } from '../../core/form/locate';

declare global {
  interface Window {
    acquireVsCodeApi: () => {
      postMessage: (msg: unknown) => void;
      getState: () => unknown;
      setState: (s: unknown) => void;
    };
  }
}

const vscode = window.acquireVsCodeApi();

let currentNode: string | null = null;
let currentLayout: FormLayout | null = null;
let currentValues: Record<string, FormValue> = {};
let currentVersion: string | null = null;
let rowsById: Map<string, FormRow> = new Map();
let pendingOptions: Map<number, (opts: FormOption[]) => void> = new Map();
let optionsSeq = 1;
/** Редакторы кода по путям полей (мягкая синхронизация `state`). */
let codeEditors: Map<string, EditorView> = new Map();
/** Выбранная вкладка: переживает перерисовки (нет в раскладке – первая). */
let activeTab: string | null = null;
/**
 * Значения, по которым форма реально нарисована/синхронизирована. `currentValues`
 * обновляется и локально (до ответа расширения) – сравнивать «что видно» нужно
 * с `renderedValues`, иначе смена `type` не перестроит поля.
 */
let renderedValues: Record<string, FormValue> = {};
/** Следующий `state` перерисовать целиком (правка меняет структуру формы). */
let forceFullRender = false;
/** Раскрытые строки таблиц (`details-…`): переживают перерисовки. */
const expandedRows = new Set<string>();
/** После Add: таблица, в чью последнюю строку вернуть фокус. */
let focusTable: string | null = null;

const root = document.getElementById('form-root');

/** Nonce для style-тегов CodeMirror (строгий CSP; кладёт extension). */
function cspNonce(): string {
  return document.querySelector<HTMLMetaElement>('meta[name="zbx-csp-nonce"]')?.content ?? '';
}

/** Опции монтажа редакторов: правка пользователя → сообщение `edit`. */
function codeEditorOptions(): CodeEditorOptions {
  return {
    nonce: cspNonce(),
    version: currentVersion,
    onEdit: (path, value, field) => {
      const table = field === undefined ? null : tableOf(field);
      if (field !== undefined && table !== null) {
        if (isStepList(table) && path === 'parameters') editStepParam(field, table, 0, value);
        else editTableCell(field, table, path, value);
      } else sendEdit(path, value);
    },
  };
}

function post(msg: WebviewMessage): void {
  vscode.postMessage(msg);
}

/** Значение контрола → `FormValue` (скаляр). */
function scalarFrom(el: HTMLElement): FormValue {
  if (el instanceof HTMLInputElement) {
    if (el.dataset.cellCheck !== undefined) return el.checked ? el.value : '';
    if (el.type === 'checkbox') return el.checked ? '1' : '0';
    if (el.type === 'number') {
      const n = Number(el.value);
      return el.value === '' ? '' : Number.isNaN(n) ? el.value : n;
    }
    return el.value;
  }
  if (el instanceof HTMLTextAreaElement) return el.value;
  if (el instanceof HTMLSelectElement) return el.value;
  return '';
}

/**
 * Файл обновляется сразу, но набранное в текстовом поле уходит только после
 * выхода из него (или Enter / Ctrl+S): недописанный ключ не должен попасть в
 * файл и переписать ссылки на себя. Таймер этого не гарантирует.
 */
const held = new Map<string, { type: 'edit'; nodeId: string; path: string; value: FormValue }>();
let rendering = false;

function flushHeld(): void {
  if (rendering) return;
  const messages = [...held.values()];
  held.clear();
  messages.forEach(post);
}

function isTyping(): boolean {
  const el = document.activeElement;
  return (
    el instanceof HTMLTextAreaElement ||
    (el instanceof HTMLInputElement && (el.type === 'text' || el.type === 'search')) ||
    el?.closest('.cm-editor') != null
  );
}

/** Отправить правку поля (путь из `name` контрола). */
function sendEdit(path: string, value: FormValue): void {
  if (currentNode === null || path === '') return;
  currentValues = { ...currentValues, [path]: value };
  const key = `${currentNode}|${path}`;
  inFlight.set(key, [...(inFlight.get(key) ?? []), JSON.stringify(value)]);
  const message = { type: 'edit' as const, nodeId: currentNode, path, value };
  if (isTyping()) held.set(key, message);
  else {
    held.delete(key);
    flushHeld();
    post(message);
  }
  if (typeof value === 'string') queueScriptSync(currentNode, `field/${path}`, value);
}

/** Запросить динамические опции для источника (по `data-option-source`). */
function requestOptions(kind: string, query: string): void {
  const requestId = optionsSeq++;
  post({
    type: 'options',
    requestId,
    source: { kind: kind as OptionSourceKind },
    query,
  });
}

const TABLE_SELECTOR = 'table.table-forms[data-field-name], ul.preprocessing-list[data-field-name]';
const ROW_SELECTOR = 'tr.form_row, li.preprocessing-list-item';

/** Ближайшая таблица (или список шагов), в которой лежит элемент. */
const tableOf = (el: Element): HTMLElement | null => el.closest<HTMLElement>(TABLE_SELECTOR);
const allTables = (container: HTMLElement): HTMLElement[] =>
  Array.from(container.querySelectorAll<HTMLElement>(TABLE_SELECTOR));

let restoringFocus = false;

/** Значения, от которых зависят списки колонок телеметрии. */
const QUERY_KINDS = ['query.signal_type', 'query.metric_point_type'];

/** Путь в объекте для поля с фокусом (`overrides.0.filter.conditions.1.macro`). */
function fieldPathOf(el: HTMLElement): string | null {
  const code = el.closest<HTMLElement>('.zbx-code-field');
  let name = code?.dataset.path ?? el.getAttribute('name') ?? '';
  if (el.matches('[data-int-main], .zbx-intervals input')) name = 'delay';
  name = name.replace(/^zbxmode:/, '');
  const table = tableOf(el);
  if (table === null) return name === '' ? null : name;
  const index = rowIndexOf(el, table);
  const loc = locOf(table);
  const parts: (string | number)[] = [loc.top];
  for (const step of loc.steps) parts.push(step.index, step.field);
  if (index < 0) return parts.join('.');
  if (/\[on_fail\]$/.test(name)) name = 'error_handler';
  name = name.replace(/^parameters\[(\d+)\]$/, 'parameters.$1');
  parts.push(index);
  if (name !== '') parts.push(name);
  return parts.join('.');
}

/** Фокус на поле – редактор переходит к его значению. */
function initFieldReveal(container: HTMLElement): void {
  container.addEventListener('focusin', (e) => {
    if (restoringFocus || currentNode === null) return;
    const target = e.target as HTMLElement;
    if (!target.matches('input, select, textarea, [contenteditable="true"]')) return;
    const path = fieldPathOf(target);
    if (path !== null) post({ type: 'reveal', nodeId: currentNode, path });
  });
}

/**
 * Кэш на время одного прохода обновления формы (`applyValuesInPlace`): строки
 * таблицы и её адрес не меняются, а считались бы заново для каждого поля
 * (квадратичный рост на длинных списках шагов). Вне прохода – `null`.
 */
let passCache: { rows: Map<HTMLElement, HTMLElement[]>; locs: Map<HTMLElement, TableLoc> } | null =
  null;

/** Строки (записи) таблицы – только её собственные, без вложенных. */
function rowsOf(table: HTMLElement): HTMLElement[] {
  const cached = passCache?.rows.get(table);
  if (cached !== undefined) return cached;
  // Порядок записей – как в файле (`data-row`), даже когда строки отсортированы на экране.
  const rows = collectRows(table).sort(
    (a, b) => Number(a.dataset.row ?? 0) - Number(b.dataset.row ?? 0),
  );
  passCache?.rows.set(table, rows);
  return rows;
}

function collectRows(table: HTMLElement): HTMLElement[] {
  const holder = table instanceof HTMLTableElement ? table.tBodies[0] : table;
  if (!holder) return [];
  return Array.from(holder.children).filter((child): child is HTMLElement =>
    child.matches(ROW_SELECTOR),
  );
}

/** Адрес массива записей в данных по положению таблицы в DOM. */
function locOf(table: HTMLElement): TableLoc {
  const cached = passCache?.locs.get(table);
  if (cached !== undefined) return cached;
  const loc = computeLoc(table);
  passCache?.locs.set(table, loc);
  return loc;
}

function computeLoc(table: HTMLElement): TableLoc {
  const field = table.dataset.fieldName ?? '';
  const details = table.closest<HTMLElement>('tr.form_row-details');
  const summary = details?.previousElementSibling;
  const parentTable = summary instanceof HTMLElement ? tableOf(summary) : null;
  if (details === null || !(summary instanceof HTMLElement) || parentTable === null) {
    return { top: field, steps: [] };
  }
  const parent = locOf(parentTable);
  const index = rowsOf(parentTable).indexOf(summary);
  return { top: parent.top, steps: [...parent.steps, { index: Math.max(0, index), field }] };
}

/** Опубликовать новое значение таблицы верхнего уровня. */
function commitTable(top: string, value: FormValue): void {
  sendEdit(top, top === 'overrides' ? normalizeOverrides(value, currentVersion) : value);
}

/** Заготовка новой записи (`data-seed` таблицы). */
function seedOfTable(table: HTMLElement): Record<string, FormValue> {
  try {
    const parsed = JSON.parse(table.dataset.seed ?? '{}') as unknown;
    if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const seed = parsed as Record<string, FormValue>;
    // Новый шаг: параметры по умолчанию его типа (как при выборе типа в Zabbix).
    return isStepList(table) && typeof seed['type'] === 'string'
      ? (changeStepType(seed, seed['type']) as Record<string, FormValue>)
      : seed;
  } catch {
    return {};
  }
}

const isStepList = (table: HTMLElement): boolean => table.matches('ul.preprocessing-list');

/** Строка записи для элемента; поле из раскрытой карточки относится к строке над ней. */
function rowOf(el: Element): HTMLElement | null {
  const row = el.closest<HTMLElement>(`${ROW_SELECTOR}, tr.form_row-details`);
  if (row === null || !row.classList.contains('form_row-details')) return row;
  return row.previousElementSibling as HTMLElement | null;
}

/** Строка таблицы и её индекс для элемента внутри таблицы. */
function rowIndexOf(el: HTMLElement, table: HTMLElement): number {
  const row = rowOf(el);
  return row === null ? -1 : rowsOf(table).indexOf(row);
}

/** Применить `fn` к записи шага/строки, в которой лежит элемент. */
function updateRecordOf(
  el: HTMLElement,
  table: HTMLElement,
  fn: (record: Record<string, FormValue>) => Record<string, FormValue>,
): void {
  const index = rowIndexOf(el, table);
  if (index < 0) return;
  const loc = locOf(table);
  commitTable(loc.top, updateRow(currentValues, loc, index, fn));
}

/** Параметр шага препроцессинга `parameters[index]`. */
function editStepParam(el: HTMLElement, table: HTMLElement, index: number, value: string): void {
  if (el instanceof HTMLSelectElement) forceFullRender = true; // меняет видимые поля
  updateRecordOf(el, table, (rec) => setStepParam(rec, index, value) as Record<string, FormValue>);
  // Скрипт шага может быть открыт во вкладке VS Code: показать правку и там.
  const step = rowIndexOf(el, table);
  if (index === 0 && step >= 0 && currentNode !== null && isStepList(table)) {
    queueScriptSync(currentNode, `${locOf(table).top}/${step}`, value);
  }
}

/**
 * `script-sync` идёт не на каждую букву, а после короткой паузы в наборе:
 * вкладке редактора достаточно последнего текста. Незавершённая отправка
 * уходит сразу, если печатать начали в другом шаге.
 */
const SCRIPT_SYNC_DELAY_MS = 80;
let scriptSyncTimer: ReturnType<typeof setTimeout> | undefined;
let scriptSyncPending: { nodeId: string; key: string; value: string } | null = null;

function flushScriptSync(): void {
  if (scriptSyncTimer !== undefined) clearTimeout(scriptSyncTimer);
  scriptSyncTimer = undefined;
  if (scriptSyncPending !== null) post({ type: 'script-sync', ...scriptSyncPending });
  scriptSyncPending = null;
}

function queueScriptSync(nodeId: string, key: string, value: string): void {
  if (scriptSyncPending !== null && scriptSyncPending.key !== key) flushScriptSync();
  scriptSyncPending = { nodeId, key, value };
  if (scriptSyncTimer !== undefined) clearTimeout(scriptSyncTimer);
  scriptSyncTimer = setTimeout(flushScriptSync, SCRIPT_SYNC_DELAY_MS);
}

/** Смена типа шага: параметры сбрасываются на умолчания нового типа. */
function editStepType(el: HTMLElement, table: HTMLElement, type: string): void {
  forceFullRender = true;
  updateRecordOf(el, table, (rec) => changeStepType(rec, type) as Record<string, FormValue>);
}

/** Правка ячейки: пишем в запись по адресу в данных, а не по `name` ячейки. */
function editTableCell(el: HTMLElement, table: HTMLElement, leaf: string, value: FormValue): void {
  const row = rowOf(el);
  if (row === null || leaf === '') return;
  const index = rowsOf(table).indexOf(row);
  if (index < 0) return;
  const loc = locOf(table);
  const keepEmpty = el.getAttribute('aria-required') === 'true';
  if (el instanceof HTMLSelectElement) forceFullRender = true; // меняет видимые колонки
  // Percentile в файле – список из одного параметра.
  if (loc.top === 'query.aggregated_columns' && leaf === 'parameters' && value !== '')
    value = [String(value)];
  commitTable(loc.top, setCell(currentValues, loc, index, leaf, value, keepEmpty));
}

/** Чекбокс «Custom on fail» шага: включает/выключает error_handler. */
function editOnFail(el: HTMLInputElement, table: HTMLElement): void {
  const row = el.closest<HTMLElement>(ROW_SELECTOR);
  if (row === null) return;
  const index = rowsOf(table).indexOf(row);
  if (index < 0) return;
  const loc = locOf(table);
  forceFullRender = true;
  let next = setCell(currentValues, loc, index, 'error_handler', el.checked ? 'DISCARD_VALUE' : '');
  currentValues = { ...currentValues, [loc.top]: next };
  if (!el.checked) {
    next = setCell(currentValues, loc, index, 'error_handler_params', '');
  }
  commitTable(loc.top, next);
}

/** Перетаскивание: исходная строка и место вставки (индекс «перед»). */
interface DragState {
  table: HTMLElement;
  row: HTMLElement;
  from: number;
  before: number | null;
}
let drag: DragState | null = null;

const DROP_CLASSES = ['zbx-drop-before', 'zbx-drop-after'];

function clearDropMarks(container: HTMLElement): void {
  container.querySelectorAll<HTMLElement>('.zbx-drop-before, .zbx-drop-after').forEach((el) => {
    el.classList.remove(...DROP_CLASSES);
  });
}

function endDrag(container: HTMLElement): void {
  if (drag !== null) {
    drag.row.draggable = false;
    drag.row.classList.remove('zbx-dragging');
  }
  clearDropMarks(container);
  drag = null;
}

/**
 * Перестановка строк мышью за значок `.drag-icon` (шаги препроцессинга и
 * строки таблиц, в т.ч. вложенных). Строка делается `draggable` только на
 * время нажатия на ручку – иначе она мешала бы выделять текст в полях.
 * Порядок меняется в данных (`moveRow`), форма перерисовывается целиком.
 */
function initDragSort(container: HTMLElement): void {
  container.addEventListener('mousedown', (e) => {
    const handle = (e.target as HTMLElement | null)?.closest<HTMLElement>('.drag-icon');
    if (!handle) return;
    const row = handle.closest<HTMLElement>(ROW_SELECTOR);
    if (row === null || tableOf(row) === null) return;
    row.draggable = true;
  });
  container.addEventListener('mouseup', () => {
    container.querySelectorAll<HTMLElement>('[draggable="true"]').forEach((el) => {
      if (drag === null) el.draggable = false;
    });
  });
  container.addEventListener('dragstart', (e) => {
    const row = (e.target as HTMLElement | null)?.closest<HTMLElement>(ROW_SELECTOR);
    const table = row === null || row === undefined ? null : tableOf(row);
    if (row === null || row === undefined || table === null || !row.draggable) return;
    const from = rowsOf(table).indexOf(row);
    if (from < 0) return;
    drag = { table, row, from, before: null };
    if (e.dataTransfer) {
      e.dataTransfer.effectAllowed = 'move';
      e.dataTransfer.setData('text/plain', ''); // без данных drag не стартует в Firefox
    }
    row.classList.add('zbx-dragging');
  });
  container.addEventListener('dragover', (e) => {
    if (drag === null) return;
    const row = (e.target as HTMLElement | null)?.closest<HTMLElement>(ROW_SELECTOR);
    if (row === null || row === undefined || tableOf(row) !== drag.table) return;
    const index = rowsOf(drag.table).indexOf(row);
    if (index < 0) return;
    e.preventDefault(); // разрешает drop
    if (e.dataTransfer) e.dataTransfer.dropEffect = 'move';
    const rect = row.getBoundingClientRect();
    const after = e.clientY >= rect.top + rect.height / 2;
    drag.before = after ? index + 1 : index;
    clearDropMarks(container);
    row.classList.add(after ? 'zbx-drop-after' : 'zbx-drop-before');
  });
  container.addEventListener('drop', (e) => {
    if (drag === null) return;
    e.preventDefault();
    const { table, from, before } = drag;
    endDrag(container);
    if (before === null) return;
    const loc = locOf(table);
    forceFullRender = true;
    commitTable(loc.top, moveRow(currentValues, loc, from, before));
  });
  container.addEventListener('dragend', () => endDrag(container));
}

/** Запросы на редактирование скрипта: куда записать результат Apply из вкладки VS Code. */
interface PendingScript {
  /** Поле верхнего уровня (иначе – шаг препроцессинга `loc`/`index`). */
  path?: string;
  nodeId: string;
  loc: TableLoc;
  index: number;
}
const pendingScripts = new Map<number, PendingScript>();
let nextScriptRequest = 1;

/** Имя вкладки редактора: `<key-или-имя-объекта>-step-N` (безопасные символы – на стороне расширения). */
const scriptTabName = (index: number): string => {
  const base = scalarOf(currentValues['key']) || scalarOf(currentValues['name']) || 'item';
  return `${base}-step-${index + 1}`;
};

/**
 * Шаг JavaScript: поле правится прямо в форме, а кнопка Edit открывает скрипт
 * в отдельной вкладке редактора VS Code (расширение, `scriptEditor.ts`). Значение
 * приходит обратно только по Apply (`script-result`).
 */
function initScriptEditor(container: HTMLElement): void {
  container.addEventListener('click', (e) => {
    const trigger = (e.target as HTMLElement | null)?.closest<HTMLElement>('.js-script-edit');
    if (!trigger || currentNode === null) return;
    const table = tableOf(trigger);
    if (table === null || !isStepList(table)) return;
    const index = rowIndexOf(trigger, table);
    if (index < 0) return;
    const loc = locOf(table); // адрес фиксируем сейчас: форму могут перерисовать
    const record = recordAt(currentValues, loc, index);
    const requestId = nextScriptRequest++;
    pendingScripts.set(requestId, { nodeId: currentNode, loc, index });
    post({
      type: 'edit-script',
      requestId,
      nodeId: currentNode,
      key: `${loc.top}/${index}`,
      name: scriptTabName(index),
      value: stepParams((record ?? {}) as Record<string, unknown>)[0] ?? '',
    });
  });
}

/** Текст из вкладки редактора (правка / Apply / Discard): записать в `parameters[0]` шага. */
function applyScriptResult(msg: Extract<ExtensionMessage, { type: 'script-result' }>): void {
  const pending = pendingScripts.get(msg.requestId);
  if (pending === undefined || pending.nodeId !== currentNode || msg.nodeId !== currentNode) return;
  // Промежуточные правки из открытой вкладки приходят много раз; финальный (Apply/Discard) – один.
  if (msg.final) pendingScripts.delete(msg.requestId);
  if (pending.path !== undefined) {
    sendEdit(pending.path, msg.value);
    return;
  }
  commitTable(
    pending.loc.top,
    updateRow(
      currentValues,
      pending.loc,
      pending.index,
      (rec) => setStepParam(rec, 0, msg.value) as Record<string, FormValue>,
    ),
  );
}

/** Как Parse в Zabbix: параметры из URL переносятся в Query fields. */
function parseUrl(container: HTMLElement): void {
  const input = container.querySelector<HTMLInputElement>('input[name="url"]');
  const match = /^([^?]*)\?([^#]*)(#.*)?$/.exec(input?.value ?? '');
  if (!input || !match) return;
  const decode = (s: string): string => {
    try {
      return decodeURIComponent(s.replace(/\+/g, ' '));
    } catch {
      return s;
    }
  };
  const fields = match[2]!
    .split('&')
    .filter(Boolean)
    .map((pair) => {
      const [name = '', ...value] = pair.split('=');
      return { name: decode(name), value: decode(value.join('=')) };
    });
  const old = currentValues['query_fields'];
  input.value = match[1] ?? '';
  sendEdit('url', input.value);
  commitTable('query_fields', [...(Array.isArray(old) ? old : []), ...fields] as FormValue);
}

/** Edit у поля формы: открыть во вкладке VS Code; кнопка Value mappings. */
function initFieldEditor(container: HTMLElement): void {
  container.addEventListener('click', (e) => {
    const target = e.target as HTMLElement;
    if (target.closest('.js-url-parse')) {
      parseUrl(container);
      return;
    }
    if (target.closest('.js-open-valuemaps')) {
      post({ type: 'open-valuemaps' });
      return;
    }
    const path = target.closest<HTMLElement>('.js-field-edit')?.dataset.path;
    if (path === undefined || currentNode === null) return;
    const requestId = nextScriptRequest++;
    pendingScripts.set(requestId, {
      nodeId: currentNode,
      path,
      loc: { top: path, steps: [] },
      index: 0,
    });
    const type = scalarOf(currentValues['type']);
    const ext =
      path === 'posts'
        ? ({ JSON: 'json', XML: 'xml' }[scalarOf(currentValues['post_type'])] ?? 'txt')
        : path === 'params' && (type === 'SCRIPT' || type === 'BROWSER')
          ? 'js'
          : path === 'params' && type === 'ODBC'
            ? 'sql'
            : path === 'params' && (type === 'SSH' || type === 'TELNET')
              ? 'sh'
              : path.endsWith('expression') || (path === 'params' && type === 'CALCULATED')
                ? 'zbxexpr'
                : 'txt';
    const base = scalarOf(currentValues['key']) || scalarOf(currentValues['name']) || 'object';
    post({
      type: 'edit-script',
      requestId,
      nodeId: currentNode,
      key: `field/${path}`,
      name: `${base}-${path}`,
      value: scalarOf(currentValues[path]),
      ext,
    });
  });
}

/** Add / Remove (делегирование на корне; вешается один раз). */
function initTableButtons(container: HTMLElement): void {
  container.addEventListener('click', (e) => {
    // Группы параметров шага (SNMP walk to JSON): Add / Remove внутри шага.
    const groupButton = (e.target as HTMLElement | null)?.closest<HTMLButtonElement>(
      '.step-group-add, .step-group-remove',
    );
    if (groupButton) {
      const stepTable = tableOf(groupButton);
      if (stepTable === null || !isStepList(stepTable)) return;
      const group = Number(groupButton.dataset.group ?? '-1');
      forceFullRender = true;
      updateRecordOf(groupButton, stepTable, (rec) => {
        const type = scalarOf(rec['type']);
        return (
          groupButton.classList.contains('step-group-add')
            ? addStepGroup(rec, type)
            : removeStepGroup(rec, type, group)
        ) as Record<string, FormValue>;
      });
      return;
    }
    const button = (e.target as HTMLElement | null)?.closest<HTMLButtonElement>(
      '.element-table-add, .element-table-remove',
    );
    if (!button || button.disabled) return;
    const table = tableOf(button);
    if (table === null) return;
    const loc = locOf(table);
    forceFullRender = true;
    if (button.closest('[data-blank]') !== null) return; // Remove пустой строки
    if (button.classList.contains('element-table-add')) {
      focusTable = loc.steps.length === 0 ? loc.top : null;
      if (table.querySelector('[data-blank]') !== null) {
        // Пустая строка уже показана: создаём её в данных и добавляем вторую.
        currentValues = {
          ...currentValues,
          [loc.top]: addRow(currentValues, loc, seedOfTable(table)),
        };
      }
      commitTable(loc.top, addRow(currentValues, loc, seedOfTable(table)));
      return;
    }
    const row = button.closest<HTMLElement>(ROW_SELECTOR);
    const index = row === null ? -1 : rowsOf(table).indexOf(row);
    if (index < 0) return;
    commitTable(loc.top, removeRow(currentValues, loc, index));
  });
}

/** Обработка изменения контрола (делегирование). */
/** Собирает `delay` из полей интервалов и отправляет, если строка изменилась. */
function commitIntervals(container: HTMLElement): void {
  const hidden = container.querySelector<HTMLInputElement>('input[type="hidden"][name="delay"]');
  const main = container.querySelector<HTMLInputElement>('[data-int-main]');
  if (!hidden || !main) return;
  const custom = Array.from(container.querySelectorAll('.zbx-intervals tbody tr')).map((tr) => {
    const text = (part: string): string =>
      tr.querySelector<HTMLInputElement>(`[data-int="${part}"]`)?.value.trim() ?? '';
    const scheduling =
      tr.querySelector<HTMLInputElement>('input[type="radio"]:checked')?.value === 'Scheduling';
    const period = tr.querySelector<HTMLInputElement>('[data-int="period"]');
    if (period) period.hidden = scheduling;
    return { scheduling, interval: text('interval'), period: text('period') };
  });
  const value = composeDelay(main.value.trim(), custom);
  if (value === hidden.value) return;
  hidden.value = value;
  const table = tableOf(hidden);
  if (table === null) sendEdit('delay', value);
  else editTableCell(hidden, table, 'delay', value);
}

/** Изменение `delay` извне (правка текста): поля перестраиваются из строки. */
function syncIntervals(container: HTMLElement, value: string): void {
  const hidden = container.querySelector<HTMLInputElement>('input[type="hidden"][name="delay"]');
  const main = container.querySelector<HTMLInputElement>('[data-int-main]');
  const body = container.querySelector('.zbx-intervals tbody');
  if (!hidden || !main || !body || hidden.value === value) return;
  const parsed = parseDelay(value);
  hidden.value = value;
  main.value = parsed.main;
  body.innerHTML = (parsed.custom.length > 0 ? parsed.custom : [BLANK_INTERVAL])
    .map(renderIntervalRow)
    .join('');
}

function initIntervals(container: HTMLElement): void {
  container.addEventListener('click', (e) => {
    const target = e.target as HTMLElement;
    const box = target.closest<HTMLElement>('[data-interval-box]') ?? container;
    const body = box.querySelector('.zbx-intervals tbody');
    if (!body) return;
    if (target.closest('.js-int-add')) {
      body.insertAdjacentHTML('beforeend', renderIntervalRow(BLANK_INTERVAL));
    } else if (target.closest('.js-int-remove')) {
      target.closest('tr')?.remove();
      if (body.children.length === 0) body.innerHTML = renderIntervalRow(BLANK_INTERVAL);
      commitIntervals(box);
    }
  });
}

let completionData: CompletionData = { macros: [], keys: [] };

let openSuggest: () => void = () => {};

function handleChange(e: Event): void {
  const target = e.target as HTMLElement;
  if (target.matches('[data-int-main], .zbx-intervals input')) {
    const box = target.closest<HTMLElement>('[data-interval-box]') ?? root;
    if (e.type === 'change' && box) commitIntervals(box);
    return;
  }
  if (
    !(target instanceof HTMLInputElement) &&
    !(target instanceof HTMLTextAreaElement) &&
    !(target instanceof HTMLSelectElement)
  ) {
    return;
  }
  const name = target.getAttribute('name') ?? '';
  if (name === '') return;
  if (name.startsWith('zbxmode:')) {
    const path = name.slice('zbxmode:'.length);
    const value = target.getAttribute('data-set') ?? '';
    const field = target
      .closest('.zbx-mode-field')
      ?.querySelector<HTMLInputElement>('[data-modal]');
    if (field) {
      field.disabled = isModeOff(path, value);
      field.value = field.disabled ? '' : value;
    }
    sendEdit(path, value);
    return;
  }
  if (target.hasAttribute('data-modal') && e.type === 'input') return;
  if (QUERY_KINDS.includes(name)) forceFullRender = true; // меняет списки колонок
  // Поле формулы включается сразу, не дожидаясь ответа расширения.
  const formula = target.parentElement?.querySelector<HTMLInputElement>(
    `[data-formula-of="${name}"]`,
  );
  if (formula) formula.disabled = target.value !== 'FORMULA';
  const table = tableOf(target);
  if (table !== null) {
    const { override, leaf } = target.dataset;
    if (override !== undefined && target instanceof HTMLInputElement) {
      const seed = target.dataset.default ?? '';
      const list = seed.startsWith('[');
      forceFullRender = true;
      const on = list ? (JSON.parse(seed) as FormValue) : seed;
      editTableCell(target, table, override, target.checked ? on : list ? [] : '');
      return;
    }
    if (leaf !== undefined) {
      forceFullRender = true;
      editTableCell(target, table, leaf, target.value);
      return;
    }
    const param = /^parameters\[(\d+)\]$/.exec(name);
    if (target instanceof HTMLInputElement && /^preprocessing\[\d+\]\[on_fail\]$/.test(name)) {
      editOnFail(target, table);
    } else if (isStepList(table) && param !== null) {
      const value =
        target instanceof HTMLInputElement && target.type === 'checkbox'
          ? target.checked
            ? '1'
            : '0'
          : scalarFrom(target);
      editStepParam(target, table, Number(param[1]), String(value));
    } else if (isStepList(table) && name === 'type' && target instanceof HTMLSelectElement) {
      editStepType(target, table, target.value);
    } else if (
      isStepList(table) &&
      name === 'error_handler' &&
      target instanceof HTMLSelectElement
    ) {
      forceFullRender = true;
      updateRecordOf(target, table, (rec) => {
        const next: Record<string, FormValue> = { ...rec, error_handler: target.value };
        if (target.value === 'DISCARD_VALUE') delete next['error_handler_params'];
        return next;
      });
    } else {
      editTableCell(target, table, name, scalarFrom(target));
    }
    return;
  }
  if (target instanceof HTMLInputElement && target.type === 'checkbox') {
    const row = rowsById.get(target.id);
    const value = target.checked ? (row?.checkedValue ?? '1') : (row?.uncheckedValue ?? '0');
    sendEdit(name, value);
    return;
  }
  if (target instanceof HTMLInputElement && target.type === 'hidden') {
    // picker: значение выбрано
    sendEdit(name, target.value);
    return;
  }
  sendEdit(name, scalarFrom(target));
}

/** Инициализация multiselect-контролов (поиск + выбор опции). */
function initPickers(container: HTMLElement): void {
  // Выбор объекта – такой же список, как остальные; «-None-» очищает значение.
  container.querySelectorAll<HTMLElement>('.multiselect-control').forEach((control) => {
    const hidden = control.querySelector<HTMLInputElement>('input[type="hidden"]');
    if (!hidden) return;
    const select = document.createElement('select');
    select.name = hidden.name;
    select.id = control.querySelector('input[type="text"]')?.id ?? '';
    select.add(new Option('-None-', ''));
    control.querySelectorAll<HTMLElement>('[role="option"]').forEach((o) => {
      select.add(new Option(o.textContent ?? '', o.dataset.value ?? ''));
    });
    setSelectOption(select, hidden.value);
    control.replaceWith(select);
  });
}

/** Раскрытие строк таблиц (карточки overrides) по кнопке. */
function initRowToggles(container: HTMLElement): void {
  container.addEventListener('click', (e) => {
    const button = (e.target as HTMLElement | null)?.closest<HTMLButtonElement>(
      '[data-expand-target]',
    );
    if (!button) return;
    const details = container.ownerDocument.getElementById(button.dataset.expandTarget ?? '');
    if (!details) return;
    const open = details.hidden;
    details.hidden = !open;
    button.setAttribute('aria-expanded', String(open));
    if (open) expandedRows.add(details.id);
    else expandedRows.delete(details.id);
  });
}

/** Переключить вкладку: классы/aria у `li`, `a` и панелей. */
function activateTab(container: HTMLElement, tabId: string): void {
  const anchors = Array.from(container.querySelectorAll<HTMLElement>('.ui-tabs-anchor[data-tab]'));
  if (!anchors.some((a) => a.dataset.tab === tabId)) return;
  activeTab = tabId;
  for (const anchor of anchors) {
    const active = anchor.dataset.tab === tabId;
    anchor.setAttribute('aria-selected', String(active));
    const item = anchor.closest<HTMLElement>('.ui-tabs-tab');
    item?.classList.toggle('ui-tabs-active', active);
    item?.setAttribute('aria-expanded', String(active));
    const panel = container.ownerDocument.getElementById(anchor.dataset.tab ?? '');
    panel?.setAttribute('aria-hidden', String(!active));
  }
}

/** Переключение вкладок по клику/клавиатуре (делегирование на корне, один раз). */
function initTabs(container: HTMLElement): void {
  container.addEventListener('click', (e) => {
    const anchor = (e.target as HTMLElement | null)?.closest<HTMLElement>(
      '.ui-tabs-anchor[data-tab]',
    );
    if (!anchor) return;
    e.preventDefault(); // href="#id" не должен навигировать webview
    activateTab(container, anchor.dataset.tab ?? '');
  });
  container.addEventListener('keydown', (e) => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    const anchor = (e.target as HTMLElement | null)?.closest<HTMLElement>(
      '.ui-tabs-anchor[data-tab]',
    );
    if (!anchor) return;
    const anchors = Array.from(
      container.querySelectorAll<HTMLElement>('.ui-tabs-anchor[data-tab]'),
    );
    const next =
      anchors[
        (anchors.indexOf(anchor) + (e.key === 'ArrowRight' ? 1 : anchors.length - 1)) %
          anchors.length
      ];
    if (!next) return;
    e.preventDefault();
    activateTab(container, next.dataset.tab ?? '');
    next.focus();
  });
}

/** Число записей во всех таблицах (в т.ч. вложенных): иначе нужна перерисовка. */
function tableShape(value: FormValue | undefined): string {
  if (Array.isArray(value)) return `[${value.map(tableShape).join(',')}]`;
  if (value !== null && typeof value === 'object') {
    return `{${Object.keys(value)
      .sort()
      .map((key) => [key, tableShape((value as Record<string, FormValue>)[key])] as const)
      // Появление простого значения в пустом поле разметку не меняет.
      .filter(
        ([key, shape]) =>
          shape !== '.' ||
          ['type', 'error_handler', 'operationobject', 'evaltype', ...QUERY_KINDS].includes(key),
      )
      // От этих значений зависит набор колонок override.
      .map(([key, shape]) =>
        key === 'operationobject' || key === 'evaltype' || QUERY_KINDS.includes(key)
          ? `${key}=${String((value as Record<string, FormValue>)[key])}`
          : `${key}:${shape}`,
      )
      .join(',')}}`;
  }
  return '.';
}

const sameTableShape = (a: Record<string, FormValue>, b: Record<string, FormValue>): boolean =>
  tableShape(a) === tableShape(b);

/** Одинаковый набор id строк (порядок – как в раскладке). */
const sameIds = (a: string[], b: string[]): boolean =>
  a.length === b.length && a.every((id, index) => id === b[index]);

/**
 * Мягкое обновление – если узел, раскладка и версия не изменились и
 * набор видимых строк тот же, значения контролов и документы редакторов
 * обновляются на месте (программно, без `edit`); иначе – полная перерисовка
 * с монтажом редакторов заново.
 */
/** Отправленные и ещё не подтверждённые значения: `узел|путь` → по порядку. */
const inFlight = new Map<string, string[]>();

/** Запоздавший ответ не должен затирать то, что набрано после него. */
function skipStale(
  nodeId: string | null,
  values: Record<string, FormValue>,
): Record<string, FormValue> {
  const out = { ...values };
  for (const [key, sent] of inFlight) {
    const path = key.slice(key.lastIndexOf('|') + 1);
    if (!key.startsWith(`${nodeId}|`)) continue;
    const at = sent.indexOf(JSON.stringify(out[path]));
    const rest = sent.slice(at + 1);
    if (at < 0 || rest.length === 0) inFlight.delete(key);
    else {
      inFlight.set(key, rest);
      out[path] = JSON.parse(rest.at(-1)!) as FormValue;
    }
  }
  return out;
}

function renderState(msg: Extract<ExtensionMessage, { type: 'state' }>): void {
  if (msg.nodeId !== currentNode) flushHeld();
  msg = { ...msg, values: skipStale(msg.nodeId, msg.values) };
  // Набранное, но ещё не отправленное, поверх значений из файла.
  for (const edit of held.values()) {
    if (edit.nodeId === msg.nodeId) msg.values[edit.path] = edit.value;
  }
  const prevNode = currentNode;
  const prevLayout = currentLayout;
  const prevVersion = currentVersion;
  const prevValues = renderedValues;
  currentNode = msg.nodeId;
  currentLayout = msg.layout;
  currentVersion = msg.version;
  rowsById = new Map(layoutRows(msg.layout).map((r) => [r.id, r]));

  const renderOpts = {
    version: msg.version ?? undefined,
    activeTab: activeTab ?? undefined,
  };
  const full = forceFullRender;
  forceFullRender = false;
  const soft =
    !full &&
    root !== null &&
    sameTableShape(prevValues, msg.values) &&
    derivedText(prevValues) === derivedText(msg.values) &&
    prevNode === msg.nodeId &&
    prevLayout !== null &&
    prevVersion === msg.version &&
    JSON.stringify(prevLayout) === JSON.stringify(msg.layout) &&
    sameIds(
      visibleRowIds(prevLayout, prevValues, { version: prevVersion ?? undefined }),
      visibleRowIds(msg.layout, msg.values, renderOpts),
    );
  if (soft && root !== null) {
    currentValues = msg.values;
    renderedValues = msg.values;
    applyValuesInPlace(root, msg.values);
    syncCodeEditors(codeEditors, msg.values);
    syncCellEditors(root);
    syncOverlayEditors(msg.values);
    return;
  }

  currentValues = msg.values;
  renderedValues = msg.values;
  if (!root) return;
  // Фокус и каретка переживают полную перерисовку того же объекта.
  const active = document.activeElement as HTMLInputElement | null;
  const focused =
    prevNode === msg.nodeId && active && root.contains(active) && (active.name || active.id)
      ? {
          table: tableOf(active) ? allTables(root).indexOf(tableOf(active)!) : -1,
          row: tableOf(active) ? rowIndexOf(active, tableOf(active)!) : 0,
          name: active.name,
          id: active.id,
          start: active.selectionStart,
          end: active.selectionEnd,
        }
      : null;
  destroyCodeEditors(codeEditors);
  closeEnlargeOverlays();
  // Удаление поля с фокусом при перерисовке – не «выход из поля».
  rendering = true;
  root.innerHTML = renderFormHtml(msg.layout, msg.values, renderOpts);
  rendering = false;
  enhanceTables(root);
  initPickers(root);
  codeEditors = mountCodeEditors(root, codeEditorOptions());
  restoreExpandedRows(root);
  if (focused !== null) {
    const table = allTables(root)[focused.table];
    const scope: ParentNode | undefined =
      focused.table < 0 ? root : table && rowsOf(table)[focused.row];
    const next = Array.from(
      scope?.querySelectorAll<HTMLInputElement>('input, textarea, select') ?? [],
    ).find((el) => el.name === focused.name && (focused.table >= 0 || el.id === focused.id));
    restoringFocus = true; // возврат фокуса – не выбор поля пользователем
    next?.focus();
    restoringFocus = false;
    if (next && focused.start !== null) next.setSelectionRange?.(focused.start, focused.end);
  }
  if (focusTable !== null) {
    const wanted = focusTable;
    const added = Array.from(root.querySelectorAll<HTMLElement>(TABLE_SELECTOR)).find(
      (table) =>
        table.dataset.fieldName === wanted && table.closest('tr.form_row-details') === null,
    );
    const last = added === undefined ? undefined : rowsOf(added).at(-1);
    last?.querySelector<HTMLElement>('input:not([type=hidden]), select, textarea')?.focus();
    focusTable = null;
  }
}

/** Значения, из которых собраны выражения фильтров и сводки операций. */
function derivedText(values: Record<string, FormValue>): string {
  const found = JSON.stringify(values).match(
    /"(?:[\w.]*evaltype|macro|column|operationobject|operator|status|discover|severity|delay|history|trends|inventory_mode)":"(?:[^"\\]|\\.)*"/g,
  );
  return found?.join() ?? '';
}

/** Раскрыть строки таблиц, раскрытые до перерисовки. */
function restoreExpandedRows(container: HTMLElement): void {
  for (const id of expandedRows) {
    const details = container.ownerDocument.getElementById(id);
    if (details === null) {
      expandedRows.delete(id);
      continue;
    }
    details.hidden = false;
    container.querySelectorAll<HTMLElement>('[data-expand-target]').forEach((button) => {
      if (button.dataset.expandTarget === id) button.setAttribute('aria-expanded', 'true');
    });
  }
}

/** Значение ячейки таблицы по её адресу в данных (`undefined` – нет ключа). */
function tableCellValue(el: HTMLElement, table: HTMLElement, leaf: string): FormValue | undefined {
  const row = rowOf(el);
  if (row === null) return undefined;
  const index = rowsOf(table).indexOf(row);
  if (index < 0) return undefined;
  return getPath(recordAt(currentValues, locOf(table), index), leaf);
}

/** Текст ячейки: список из одного значения – само значение (как в рендере). */
const cellText = (value: FormValue | undefined): string =>
  Array.isArray(value)
    ? value.map((item) => scalarOf(item as FormValue)).join(' | ')
    : scalarOf(value);

/** Select: нет подходящего варианта – первый (как показывает рендер без `selected`). */
function setSelectValue(el: HTMLSelectElement, next: string): void {
  if (el.value !== next) setSelectOption(el, next);
}

/** Состояние «Custom on fail» шага по значению error_handler. */
const onFailChecked = (value: FormValue | undefined): boolean => {
  const text = scalarOf(value as FormValue);
  return text !== '' && text !== '0' && text !== 'ORIGINAL_ERROR';
};

/** Обновление значений контролов на месте (мягкое обновление `state`). */
function applyValuesInPlace(root: HTMLElement, values: Record<string, FormValue>): void {
  passCache = { rows: new Map(), locs: new Map() };
  try {
    syncControls(root, values);
  } finally {
    passCache = null;
  }
}

function syncControls(root: HTMLElement, values: Record<string, FormValue>): void {
  root.querySelectorAll<HTMLElement>('[name]').forEach((el) => {
    const name = el.getAttribute('name') ?? '';
    if (name === '') return;
    // значение – у редактора; у ячейки шага – в textarea (`syncCellEditors`)
    if (el.closest('.zbx-code-field:not(.zbx-code-field-cell)') !== null) return;
    const table = tableOf(el);
    if (table !== null) {
      // Ячейки таблиц: `name` относительный – значение берём по адресу записи.
      if (el.dataset.leaf !== undefined || el.dataset.override !== undefined) return;
      const param = /^parameters\[(\d+)\]$/.exec(name);
      if (param !== null) {
        const index = rowIndexOf(el, table);
        const rec = index < 0 ? undefined : recordAt(currentValues, locOf(table), index);
        const text = stepParams((rec ?? {}) as Record<string, unknown>)[Number(param[1])] ?? '';
        if (el instanceof HTMLInputElement && el.type === 'checkbox') el.checked = text === '1';
        else if (el instanceof HTMLSelectElement) setSelectValue(el, text);
        else if (
          (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) &&
          el.value !== text
        ) {
          el.value = text;
        }
      } else if (el instanceof HTMLInputElement && /^preprocessing\[\d+\]\[on_fail\]$/.test(name)) {
        el.checked = onFailChecked(tableCellValue(el, table, 'error_handler'));
      } else if (el instanceof HTMLInputElement && el.dataset.cellCheck !== undefined) {
        el.checked = cellText(tableCellValue(el, table, name)) === el.value;
      } else if (el instanceof HTMLSelectElement) {
        setSelectValue(el, cellText(tableCellValue(el, table, name)));
      } else if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) {
        const next = cellText(tableCellValue(el, table, name));
        if (el.value !== next) el.value = next;
      }
      return;
    }
    if (el.closest('.zbx-intervals')) return;
    const evaltype = el.dataset.formulaOf;
    if (evaltype !== undefined) (el as HTMLInputElement).disabled = values[evaltype] !== 'FORMULA';
    if (name === 'delay') {
      const fallback = [...rowsById.values()].find((r) => r.path === name)?.defaultValue;
      syncIntervals(
        el.closest<HTMLElement>('.zbx-form') ?? document.body,
        scalarOf(values[name] ?? fallback),
      );
      return;
    }
    if (el.dataset.mode !== undefined) {
      const path = name.slice('zbxmode:'.length);
      const fallback = [...rowsById.values()].find((r) => r.path === path)?.defaultValue ?? '';
      const off = isModeOff(path, scalarOf(values[path] ?? fallback));
      (el as HTMLInputElement).checked = off === (el.dataset.mode === '0');
      return;
    }
    const value =
      values[name] ??
      (el instanceof HTMLInputElement && el.type !== 'checkbox' && el.type !== 'radio'
        ? [...rowsById.values()].find((r) => r.path === name)?.defaultValue
        : undefined);
    if (el instanceof HTMLInputElement && el.dataset.modal !== undefined) {
      el.disabled = isModeOff(name, scalarOf(value));
      const text = el.disabled ? '' : scalarOf(value);
      if (el.value !== text) el.value = text;
      return;
    }
    if (el instanceof HTMLInputElement) {
      if (el.type === 'checkbox') {
        const row = rowsById.get(el.id);
        el.checked =
          row !== undefined
            ? isChecked(row, value)
            : value !== undefined && scalarOf(value) === '1';
      } else if (el.type === 'radio') {
        el.checked =
          (value === undefined
            ? [...rowsById.values()].find((r) => r.path === name)?.defaultValue
            : scalarOf(value)) === el.value;
      } else if (el.type === 'hidden') {
        const next = scalarOf(value);
        if (el.value !== next) el.value = next;
        const control = el.closest('.multiselect-control');
        if (control !== null) {
          const search = control.querySelector<HTMLInputElement>('input[type="text"]');
          if (search !== null) {
            let label = next;
            const options = Array.from(control.querySelectorAll<HTMLElement>('[role="option"]'));
            for (const option of options) {
              if ((option.dataset.value ?? '') === next) {
                label = option.textContent ?? next;
                break;
              }
            }
            search.value = label;
          }
        }
      } else {
        const next = scalarOf(value);
        if (el.value !== next) el.value = next;
      }
    } else if (el instanceof HTMLSelectElement) {
      setSelectValue(
        el,
        value === undefined ? (rowsById.get(el.id)?.defaultValue ?? '') : scalarOf(value),
      );
    } else if (el instanceof HTMLTextAreaElement) {
      const next = scalarOf(value);
      if (el.value !== next) el.value = next;
    }
  });
}

function applyOptionsResult(msg: Extract<ExtensionMessage, { type: 'options-result' }>): void {
  const cb = pendingOptions.get(msg.requestId);
  if (cb) {
    cb(msg.options);
    pendingOptions.delete(msg.requestId);
  }
}

function applyDiagnostics(msg: Extract<ExtensionMessage, { type: 'diagnostics' }>): void {
  if (!root) return;
  const byPath = new Map(msg.entries.map((e) => [e.path, e]));
  // У полей-редакторов значение носит textarea-фолбэк (скрыт), поэтому
  // класс ошибки получаем и на контейнере `.zbx-code-field` (видимая рамка).
  root.querySelectorAll<HTMLElement>('[name], .zbx-code-field[data-path]').forEach((el) => {
    if (tableOf(el) !== null) return; // `name` ячеек относительный – не путь поля
    const name = el.getAttribute('name') ?? el.dataset.path ?? '';
    const entry = byPath.get(name);
    if (entry) {
      el.classList.add('zbx-form-error');
      el.title = entry.message;
    } else {
      el.classList.remove('zbx-form-error');
      el.removeAttribute('title');
    }
  });
}

function handleMessage(raw: unknown): void {
  const msg = raw as ExtensionMessage;
  switch (msg.type) {
    case 'state':
      completionData = msg.layout?.completions ?? { macros: [], keys: [] };
      setCompletionData(completionData);
      renderState(msg);
      break;
    case 'options-result':
      applyOptionsResult(msg);
      break;
    case 'script-result':
      applyScriptResult(msg);
      break;
    case 'suggest':
      if (!startFocusedCompletion()) openSuggest();
      break;
    case 'activate-tab':
      if (root) activateTab(root, msg.tab);
      break;
    case 'diagnostics':
      applyDiagnostics(msg);
      break;
  }
}

window.addEventListener('message', (event: MessageEvent) => handleMessage(event.data));

if (root) {
  initTabs(root);
  initRowToggles(root);
  initTableButtons(root);
  initDragSort(root);
  initScriptEditor(root);
  initFieldEditor(root);
  initFieldReveal(root);
  openSuggest = initSuggest(root, (input, before) => {
    // На вкладке LLD macros макросы объявляются, а не используются.
    if (input.closest('[data-field-name="lld_macro_paths"]')) return null;
    const macro = suggest(before, 'text', completionData);
    if (macro) return macro;
    const list =
      input.name === 'units'
        ? UNITS
        : input.name === 'key'
          ? (ITEM_KEYS[scalarOf(currentValues['type']) || 'ZABBIX_PASSIVE'] ?? [])
          : [];
    const options = list.filter((o) => o.startsWith(before) && o !== before);
    return options.length > 0 ? { typed: before, options } : null;
  });
  initIntervals(root);
  // Зависимости: выбор в списке Add добавляет триггер целиком.
  root.addEventListener(
    'change',
    (e) => {
      const select = e.target as HTMLSelectElement;
      if (!select.classList.contains('zbx-dep-add')) return;
      e.stopPropagation();
      const found = completionData.triggers?.[Number(select.value)];
      const table = select.closest('table');
      if (select.value === '' || !found || !table) return;
      const loc = locOf(table);
      const record: Record<string, FormValue> = { name: found.name, expression: found.expression };
      if (found.recovery_expression !== '')
        record['recovery_expression'] = found.recovery_expression;
      commitTable(loc.top, addRow(currentValues, loc, record));
    },
    true,
  );
  // Растущие поля остаются однострочными по смыслу: Enter не вставляет перенос.
  root.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && (e.target as HTMLElement).classList.contains('zbx-grow'))
      e.preventDefault();
  });
  root.addEventListener('change', handleChange);
  root.addEventListener('focusout', flushHeld);
  window.addEventListener('blur', flushHeld);
  root.addEventListener('keydown', (e) => {
    const save = (e.ctrlKey || e.metaKey) && e.code === 'KeyS';
    if (save || (e.key === 'Enter' && e.target instanceof HTMLInputElement)) flushHeld();
  });
  root.addEventListener('input', (e) => {
    const target = e.target as HTMLElement;
    if (
      target instanceof HTMLInputElement &&
      target.type === 'text' &&
      target.closest('.multiselect-control')
    ) {
      return; // picker обрабатывает отдельно
    }
    if (target.closest('[data-blank]')) return; // пустая строка пишется по change
    handleChange(e);
  });
  // «Открыть крупно» – оверлей с большим редактором того же поля
  // (слушатель на корне живёт между перерисовками, вешается один раз).
  bindEnlargeButtons(root, () => ({
    nonce: cspNonce(),
    version: currentVersion,
    onEdit: (path, value) => sendEdit(path, value),
    getValue: (path) => scalarOf(currentValues[path]),
  }));
}

post({ type: 'ready' });
