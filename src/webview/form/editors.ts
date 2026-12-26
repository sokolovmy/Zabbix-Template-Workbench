/// <reference lib="dom" />
/**
 * H2: редакторы CodeMirror 6 для полей с вложенным кодом в форме
 * (карточки D1b/D1c – `control: code` сейчас textarea). Режимы: готовые
 * JavaScript и JSON (`@codemirror/lang-javascript`, `@codemirror/lang-json`),
 * свои для выражений и формул – подсветка на лексерах S1 (`core/lang`,
 * `exprTokens.ts`). Язык поля – `codeLang.ts` (те же поля, что H1).
 *
 * Строгий CSP: стили редактора монтируются CodeMirror'ом через
 * `EditorView.cspNonce` (nonce из `<meta name="zbx-csp-nonce">` – его
 * кладёт extension, `properties.ts`); цвета – только `var(--vscode-*)`
 * (тема), базовую тему редактора переопределяем `EditorView.theme`.
 *
 * Значение не меняется без правки пользователя: правка в черновик уходит
 * только из транзакций с `userEvent` (ввод пользователя); программная
 * синхронизация (`syncCodeEditors` при сообщении `state`) делает
 * `dispatch` без `userEvent` и уведомление не шлёт.
 */
import { autocompletion, completionKeymap, startCompletion } from '@codemirror/autocomplete';
import { suggest, type CompletionData } from '../../core/complete/suggest';
import { EditorState, Prec, Transaction, type Extension } from '@codemirror/state';
import {
  Decoration,
  type DecorationSet,
  EditorView,
  keymap,
  ViewPlugin,
  type ViewUpdate,
} from '@codemirror/view';
import { defaultKeymap, history, historyKeymap } from '@codemirror/commands';
import { javascript } from '@codemirror/lang-javascript';
import { json } from '@codemirror/lang-json';
import { HighlightStyle, syntaxHighlighting } from '@codemirror/language';
import { tags as t } from '@lezer/highlight';
import type { FormValue } from '../../../docs/contracts/view';
import { type CodeLanguage, usesLegacySyntax } from './codeLang';
import { type ExprHighlightOptions, exprHighlightTokens } from './exprTokens';

/**
 * Классы токенов JS/JSON (внешний CSS `zbx-form.css`, цвета из темы).
 * StyleModule создаётся один раз – правило style-mod.
 */
const tokenStyle = HighlightStyle.define([
  { tag: [t.string, t.special(t.string)], class: 'zbx-tok-string' },
  { tag: [t.number, t.bool, t.null], class: 'zbx-tok-number' },
  {
    tag: [t.keyword, t.controlKeyword, t.moduleKeyword, t.operatorKeyword, t.self],
    class: 'zbx-tok-keyword',
  },
  { tag: [t.comment, t.lineComment, t.blockComment], class: 'zbx-tok-comment' },
  {
    tag: [t.operator, t.compareOperator, t.arithmeticOperator, t.logicOperator, t.bitwiseOperator],
    class: 'zbx-tok-operator',
  },
  { tag: [t.function(t.variableName), t.function(t.propertyName)], class: 'zbx-tok-function' },
  { tag: t.variableName, class: 'zbx-tok-variable' },
  { tag: [t.propertyName, t.labelName], class: 'zbx-tok-property' },
  { tag: t.regexp, class: 'zbx-tok-regexp' },
]);

/**
 * Переопределение базовой темы CodeMirror цветами из темы VS Code.
 * `EditorView.theme` монтируется после базовой темы в том же style-теге –
 * выигрывает каскад без борьбы за специфичность.
 */
const themeStyle = EditorView.theme({
  '&': {
    color: 'var(--vscode-input-foreground)',
    backgroundColor: 'var(--vscode-input-background)',
  },
  '.cm-content': { caretColor: 'var(--vscode-editorCursor-foreground)' },
  '.cm-cursor, .cm-dropCursor': { borderLeftColor: 'var(--vscode-editorCursor-foreground)' },
  '.cm-selectionBackground': { backgroundColor: 'var(--vscode-editor-selectionBackground)' },
  '&.cm-focused .cm-selectionBackground': {
    backgroundColor: 'var(--vscode-editor-selectionBackground)',
  },
});

/** true, если транзакция – правка пользователя (есть аннотация `userEvent`). */
export function isUserTransaction(update: ViewUpdate): boolean {
  return update.transactions.some((tr) => tr.annotation(Transaction.userEvent) !== undefined);
}

function buildExprDecorations(text: string, opts: ExprHighlightOptions): DecorationSet {
  const ranges = exprHighlightTokens(text, opts).map((tok) => ({
    from: tok.start,
    to: tok.end,
    value: Decoration.mark({ class: tok.cls }),
  }));
  return Decoration.set(ranges, true);
}

/** Подсветка выражения/формулы: ViewPlugin поверх лексеров S1. */
function exprHighlightExtension(opts: ExprHighlightOptions): Extension {
  class ExprHighlight {
    decorations: DecorationSet;

    constructor(view: EditorView) {
      this.decorations = buildExprDecorations(view.state.doc.toString(), opts);
    }

    update(update: ViewUpdate): void {
      if (update.docChanged) {
        this.decorations = buildExprDecorations(update.state.doc.toString(), opts);
      }
    }
  }
  return ViewPlugin.fromClass(ExprHighlight, { decorations: (v) => v.decorations });
}

export interface CodeEditorOptions {
  /** Nonce для style-тегов CodeMirror (строгий CSP); '' – без nonce. */
  nonce: string;
  /** Версия файла Zabbix (выбор синтаксиса выражений ≤5.2 / ≥5.4). */
  version: string | null | undefined;
  /** Правка пользователя: путь поля + новое значение (только userEvent). */
  onEdit: (path: string, value: string, field?: HTMLElement) => void;
}

/** Открыть подсказки в редакторе кода с фокусом; `false` – фокус не в редакторе. */
export function startFocusedCompletion(): boolean {
  const dom = document.activeElement?.closest<HTMLElement>('.cm-editor');
  const view = dom ? EditorView.findFromDOM(dom) : null;
  return view ? startCompletion(view) || true : false;
}

let completionData: CompletionData = { macros: [], keys: [] };
export function setCompletionData(data: CompletionData | undefined): void {
  completionData = data ?? { macros: [], keys: [] };
}

/** Расширения редактора поля `lang`: режим, тема, nonce, слушатель правок. */
export function buildCodeExtensions(
  lang: CodeLanguage,
  path: string,
  opts: CodeEditorOptions,
  field?: HTMLElement,
): Extension[] {
  const extensions: Extension[] = [
    history(),
    // Без встроенных сочетаний вызова: только перемещение по открытому списку.
    Prec.highest(
      keymap.of(completionKeymap.filter((k) => /^(Arrow|Page|Enter|Escape)/.test(k.key ?? ''))),
    ),
   autocompletion({
      activateOnTypingDelay: 300,
      defaultKeymap: false,
      override: [
        (context) => {
          const before = context.state.sliceDoc(0, context.pos).slice(-200);
          const found = suggest(before, lang, completionData, context.explicit);
          return found
            ? {
                from: context.pos - found.typed.length,
                options: found.options.map((label) => ({ label })),
              }
            : null;
        },
      ],
    }),
    keymap.of([...defaultKeymap, ...historyKeymap]),
    EditorView.lineWrapping,
    themeStyle,
    EditorView.updateListener.of((update) => {
      if (!isUserTransaction(update)) return;
      opts.onEdit(path, update.state.doc.toString(), field);
    }),
  ];
  if (opts.nonce !== '') extensions.push(EditorView.cspNonce.of(opts.nonce));
  switch (lang) {
    case 'javascript':
      extensions.push(javascript(), syntaxHighlighting(tokenStyle));
      break;
    case 'json':
      extensions.push(json(), syntaxHighlighting(tokenStyle));
      break;
    case 'expression':
      extensions.push(
        exprHighlightExtension({ calculated: false, legacy: usesLegacySyntax(opts.version) }),
      );
      break;
    case 'formula':
      extensions.push(
        exprHighlightExtension({ calculated: true, legacy: usesLegacySyntax(opts.version) }),
      );
      break;
  }
  return extensions;
}

const scalarString = (value: FormValue | undefined | null): string =>
  value === undefined || value === null ? '' : typeof value === 'string' ? value : String(value);

/** Программная установка документа без уведомления (значение не «меняется»). */
function syncEditorDoc(view: EditorView, value: string): void {
  if (view.state.doc.toString() === value) return;
  view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: value } });
}

/**
 * Монтаж code-плейсхолдеров (`.zbx-code-field[data-path][data-lang]`):
 * редактор в `.zbx-code-editor`, textarea-фолбэк скрыт. Ключ карты – путь
 * поля (уникален для строк формы); ячейки шагов препроцессинга
 * (`.zbx-code-field-cell`) монтируются, но в карту не попадают (путь у
 * них общий – `parameters`).
 */
export function mountCodeEditors(
  root: HTMLElement,
  opts: CodeEditorOptions,
): Map<string, EditorView> {
  const editors = new Map<string, EditorView>();
  root.querySelectorAll<HTMLElement>('.zbx-code-field[data-path][data-lang]').forEach((field) => {
    const path = field.dataset.path ?? '';
    const lang = field.dataset.lang as CodeLanguage | undefined;
    const container = field.querySelector<HTMLElement>('.zbx-code-editor');
    if (path === '' || lang === undefined || container === null) return;
    const textarea = field.querySelector<HTMLTextAreaElement>('textarea');
    const view = new EditorView({
      state: EditorState.create({
        doc: textarea?.value ?? '',
        extensions: buildCodeExtensions(lang, path, opts, field),
      }),
      parent: container,
    });
    field.classList.add('zbx-code-mounted');
    if (!field.classList.contains('zbx-code-field-cell')) editors.set(path, view);
  });
  return editors;
}

/** Редакторы ячеек шагов берут текст из своих textarea (после `state` и вкладки скрипта). */
export function syncCellEditors(root: HTMLElement): void {
  root.querySelectorAll<HTMLElement>('.zbx-code-field-cell.zbx-code-mounted').forEach((field) => {
    const textarea = field.querySelector<HTMLTextAreaElement>('textarea');
    const editor = field.querySelector<HTMLElement>('.cm-editor');
    const view = editor === null ? null : EditorView.findFromDOM(editor);
    if (textarea && view) syncEditorDoc(view, textarea.value);
  });
}

/** Уничтожить редакторы (перед перерисовкой формы). */
export function destroyCodeEditors(editors: Map<string, EditorView>): void {
  for (const view of editors.values()) view.destroy();
  editors.clear();
}

/** Синхронизация документов редакторов со значениями `state` (без edit). */
export function syncCodeEditors(
  editors: Map<string, EditorView>,
  values: Record<string, FormValue>,
): void {
  for (const [path, view] of editors) syncEditorDoc(view, scalarString(values[path]));
}

// ------------------------------------------------------------- «Открыть крупно»

export interface EnlargeOptions extends CodeEditorOptions {
  /** Текущее значение поля (для документа оверлея). */
  getValue: (path: string) => string;
}

/** Открытые оверлеи «Открыть крупно» (синхронизируются со `state`). */
const overlayViews: { view: EditorView; path: string }[] = [];

export function syncOverlayEditors(values: Record<string, FormValue>): void {
  for (const { view, path } of overlayViews) syncEditorDoc(view, scalarString(values[path]));
}

export function closeEnlargeOverlays(): void {
  for (const { view } of overlayViews) view.destroy();
  overlayViews.length = 0;
}

function openEnlargeOverlay(button: HTMLButtonElement, opts: EnlargeOptions): void {
  const path = button.dataset.path ?? '';
  const lang = button.dataset.lang as CodeLanguage | undefined;
  if (path === '' || lang === undefined) return;

  const overlay = document.createElement('div');
  overlay.className = 'zbx-code-overlay';
  overlay.setAttribute('role', 'dialog');
  overlay.setAttribute('aria-modal', 'true');
  overlay.setAttribute('aria-label', button.title || path);

  const backdrop = document.createElement('div');
  backdrop.className = 'zbx-code-overlay-backdrop';

  const panel = document.createElement('div');
  panel.className = 'zbx-code-overlay-panel';

  const head = document.createElement('div');
  head.className = 'zbx-code-overlay-head';
  const title = document.createElement('span');
  title.className = 'zbx-code-overlay-title';
  title.textContent = path;
  const closeButton = document.createElement('button');
  closeButton.type = 'button';
  closeButton.className = 'btn-link zbx-code-overlay-close';
  closeButton.textContent = 'Close';
  head.append(title, closeButton);

  const body = document.createElement('div');
  body.className = 'zbx-code-overlay-editor';
  panel.append(head, body);
  overlay.append(backdrop, panel);
  document.body.appendChild(overlay);

  const view = new EditorView({
    state: EditorState.create({
      doc: opts.getValue(path),
      extensions: buildCodeExtensions(lang, path, opts),
    }),
    parent: body,
  });
  overlayViews.push({ view, path });

  const remove = (): void => {
    const index = overlayViews.findIndex((entry) => entry.view === view);
    if (index >= 0) overlayViews.splice(index, 1);
    view.destroy();
    overlay.remove();
    document.removeEventListener('keydown', onKeyDown);
  };
  const onKeyDown = (event: KeyboardEvent): void => {
    if (event.key === 'Escape') remove();
  };
  closeButton.addEventListener('click', remove);
  backdrop.addEventListener('click', remove);
  document.addEventListener('keydown', onKeyDown);
  view.focus();
}

/** Кнопки «Открыть крупно» (делегирование; вешается один раз на корень). */
export function bindEnlargeButtons(root: HTMLElement, resolve: () => EnlargeOptions): void {
  root.addEventListener('click', (event) => {
    const button = (event.target as HTMLElement | null)?.closest<HTMLButtonElement>(
      '.zbx-code-enlarge',
    );
    if (!button) return;
    openEnlargeOverlay(button, resolve());
  });
}
