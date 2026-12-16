/// <reference lib="dom" />
/**
 * Webview панели «Свойства» (карточка F2): рендер формы по раскладке
 * (контракт F1, рендерер D1b) и обмен сообщениями с extension (контракт
 * `view.ts`).
 *
 * Изменения контролов отправляются сообщением `edit` (путь + значение);
 * extension ведёт черновик и применяет его в документ одним `WorkspaceEdit`.
 * Webview не пишет в документ напрямую и не шлёт `edit` в ответ на `state`
 * (только перерисовка) – циклов синхронизации нет.
 *
 * H2: поля с вложенным кодом – редакторы CodeMirror (`editors.ts`).
 * Сообщения `state` при том же узле, раскладке и наборе видимых строк
 * обрабатываются мягко: значения контролов и документы редакторов
 * обновляются на месте (программно, без `edit`); иначе – полная
 * перерисовка с монтажом редакторов заново.
 */
import { renderFormHtml, scalarOf, visibleRowIds } from './render';
import type {
  ExtensionMessage,
  FormLayout,
  FormOption,
  FormRow,
  FormValue,
  OptionSource,
  WebviewMessage,
} from '../../../docs/contracts/view';
import {
  bindEnlargeButtons,
  closeEnlargeOverlays,
  destroyCodeEditors,
  mountCodeEditors,
  syncCodeEditors,
  syncOverlayEditors,
  type CodeEditorOptions,
} from './editors';
import type { EditorView } from '@codemirror/view';

type OptionSourceKind = OptionSource['kind'];
import { layoutRows } from '../../core/form/locate';

declare global {
  interface Window {
    acquireVsCodeApi: () => {
      postMessage: (msg: unknown) => void;
      onDidReceiveMessage: (cb: (msg: unknown) => void) => void;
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
/** H2: редакторы кода по путям полей (мягкая синхронизация `state`). */
let codeEditors: Map<string, EditorView> = new Map();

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
    onEdit: (path, value) => sendEdit(path, value),
  };
}

function post(msg: WebviewMessage): void {
  vscode.postMessage(msg);
}

/** Значение контрола → `FormValue` (скаляр). */
function scalarFrom(el: HTMLElement): FormValue {
  if (el instanceof HTMLInputElement) {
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

/** Отправить правку поля (путь из `name` контрола). */
function sendEdit(path: string, value: FormValue): void {
  if (currentNode === null || path === '') return;
  post({ type: 'edit', nodeId: currentNode, path, value });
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

/** Обработка изменения контрола (делегирование). */
function handleChange(e: Event): void {
  const target = e.target as HTMLElement;
  if (
    !(target instanceof HTMLInputElement) &&
    !(target instanceof HTMLTextAreaElement) &&
    !(target instanceof HTMLSelectElement)
  ) {
    return;
  }
  const name = target.getAttribute('name') ?? '';
  if (name === '') return;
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
  container.querySelectorAll<HTMLElement>('.multiselect-control').forEach((control) => {
    const box = control.querySelector<HTMLElement>('.multiselect');
    const search = control.querySelector<HTMLInputElement>('input[type="text"]');
    const hidden = control.querySelector<HTMLInputElement>('input[type="hidden"]');
    const list = control.querySelector<HTMLUListElement>('.multiselect-available');
    if (!box || !search || !list) return;
    const sourceKind = box.getAttribute('data-option-source') ?? '';
    const options = Array.from(list.querySelectorAll<HTMLLIElement>('[role="option"]'));
    const labelOf = (value: string): string =>
      options.find((o) => (o.dataset.value ?? '') === value)?.textContent ?? '';
    const close = (): void => {
      list.hidden = true;
      box.classList.remove('active');
    };
    const filter = (q: string): void => {
      const needle = q.trim().toLowerCase();
      let shown = 0;
      options.forEach((o) => {
        const match = needle === '' || (o.textContent ?? '').toLowerCase().includes(needle);
        o.hidden = !match;
        if (match) shown++;
      });
      list.hidden = shown === 0;
    };
    search.addEventListener('focus', () => {
      box.classList.add('active');
      list.hidden = false;
      filter('');
      search.select();
      if (sourceKind !== '') requestOptions(sourceKind, '');
    });
    search.addEventListener('input', () => {
      filter(search.value);
      if (sourceKind !== '') requestOptions(sourceKind, search.value);
    });
    search.addEventListener('keydown', (ev) => {
      if (ev.key === 'Escape') {
        close();
        search.value = labelOf(hidden?.value ?? '');
      }
    });
    search.addEventListener('blur', () => {
      window.setTimeout(() => {
        close();
        search.value = labelOf(hidden?.value ?? '');
      }, 150);
    });
    options.forEach((option) => {
      option.addEventListener('mousedown', (ev) => {
        ev.preventDefault();
        if (hidden) hidden.value = option.dataset.value ?? '';
        search.value = option.textContent ?? '';
        options.forEach((other) => other.removeAttribute('aria-selected'));
        option.setAttribute('aria-selected', 'true');
        close();
        if (hidden) sendEdit(hidden.getAttribute('name') ?? '', hidden.value);
      });
    });
  });
}

/** Раскрытие строк таблиц (карточки overrides) по кнопке. */
function initRowToggles(container: HTMLElement): void {
  container.addEventListener('click', (e) => {
    const button = (e.target as HTMLElement | null)?.closest<HTMLButtonElement>(
      '[data-expand-target]',
    );
    if (!button) return;
    const details = container.querySelector<HTMLElement>(
      `#${CSS.escape(button.dataset.expandTarget ?? '')}`,
    );
    if (!details) return;
    const open = details.hidden;
    details.hidden = !open;
    button.setAttribute('aria-expanded', String(open));
  });
}

/** H2: одинаковый набор id строк (порядок – как в раскладке). */
const sameIds = (a: string[], b: string[]): boolean =>
  a.length === b.length && a.every((id, index) => id === b[index]);

/**
 * H2: мягкое обновление – если узел, раскладка и версия не изменились и
 * набор видимых строк тот же, значения контролов и документы редакторов
 * обновляются на месте (программно, без `edit`); иначе – полная перерисовка
 * с монтажом редакторов заново.
 */
function renderState(msg: Extract<ExtensionMessage, { type: 'state' }>): void {
  const prevNode = currentNode;
  const prevLayout = currentLayout;
  const prevVersion = currentVersion;
  const prevValues = currentValues;
  currentNode = msg.nodeId;
  currentLayout = msg.layout;
  currentVersion = msg.version;
  rowsById = new Map(layoutRows(msg.layout).map((r) => [r.id, r]));

  const renderOpts = { version: msg.version ?? undefined };
  const soft =
    root !== null &&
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
    applyValuesInPlace(root, msg.values);
    syncCodeEditors(codeEditors, msg.values);
    syncOverlayEditors(msg.values);
    return;
  }

  currentValues = msg.values;
  if (!root) return;
  destroyCodeEditors(codeEditors);
  closeEnlargeOverlays();
  root.innerHTML = renderFormHtml(msg.layout, msg.values, renderOpts);
  initPickers(root);
  initRowToggles(root);
  codeEditors = mountCodeEditors(root, codeEditorOptions());
}

/** H2: обновление значений контролов на месте (мягкое обновление `state`). */
function applyValuesInPlace(root: HTMLElement, values: Record<string, FormValue>): void {
  root.querySelectorAll<HTMLElement>('[name]').forEach((el) => {
    const name = el.getAttribute('name') ?? '';
    if (name === '') return;
    if (el.closest('.zbx-code-field') !== null) return; // значение – у редактора
    const value = values[name];
    if (el instanceof HTMLInputElement) {
      if (el.type === 'checkbox') {
        const row = rowsById.get(el.id);
        el.checked = value !== undefined && scalarOf(value) === (row?.checkedValue ?? '1');
      } else if (el.type === 'radio') {
        el.checked = value !== undefined && scalarOf(value) === el.value;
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
    } else if (el instanceof HTMLTextAreaElement || el instanceof HTMLSelectElement) {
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
  // H2: у полей-редакторов значение носит textarea-фолбэк (скрыт), поэтому
  // класс ошибки получаем и на контейнере `.zbx-code-field` (видимая рамка).
  root.querySelectorAll<HTMLElement>('[name], .zbx-code-field[data-path]').forEach((el) => {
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
      renderState(msg);
      break;
    case 'options-result':
      applyOptionsResult(msg);
      break;
    case 'diagnostics':
      applyDiagnostics(msg);
      break;
  }
}

vscode.onDidReceiveMessage(handleMessage);

if (root) {
  root.addEventListener('change', handleChange);
  root.addEventListener('input', (e) => {
    const target = e.target as HTMLElement;
    if (
      target instanceof HTMLInputElement &&
      target.type === 'text' &&
      target.closest('.multiselect-control')
    ) {
      return; // picker обрабатывает отдельно
    }
    handleChange(e);
  });
  // H2: «Открыть крупно» – оверлей с большим редактором того же поля
  // (слушатель на корне живёт между перерисовками, вешается один раз).
  bindEnlargeButtons(root, () => ({
    nonce: cspNonce(),
    version: currentVersion,
    onEdit: (path, value) => sendEdit(path, value),
    getValue: (path) => scalarOf(currentValues[path]),
  }));
}

post({ type: 'ready' });
