/**
 * Панель «Свойства» (карточка F2): WebviewView формы, синхронизированной с
 * текстом. Изменение текста обновляет дерево и форму; курсор выделяет узел.
 * «Применить»/«Отменить» – команды в view/title, активные при несохранённом
 * черновике (context key). «Применить» выполняет один `WorkspaceEdit`.
 *
 * Черновик (контракт `src/core/form/draft.ts`) помнит ID узла, версию и
 * исходные значения; при переключении узлов черновики сохраняются. Если те же
 * поля изменились в тексте – диалог «Взять из документа» / «Оставить моё».
 * При правке с изменённым ключом/именем/шаблоном ссылки из индекса (S2)
 * обновляются в том же `WorkspaceEdit` (карточка F3).
 */
import { scopedMacros } from '../core/complete/scope';
import * as path from 'node:path';
import * as crypto from 'node:crypto';
import type * as vscodeNs from 'vscode';
import type { FormKind, FormValue, OptionSource, WebviewMessage } from '../../docs/contracts/view';
import type { EditOp, EditPath, EditReplacement } from '../../docs/contracts/edit';
import type { RenameChange, RenamePlan } from '../../docs/contracts/rename';
import { applyEdits } from '../core/edit';
import { relocateTrigger } from '../core/edit/relocate';
import { buildModel } from '../core/model/model';
import { planReferenceUpdates } from '../core/rename';
import {
  buildValues,
  createMissingParents,
  diffToOps,
  fieldRange,
  locateObject,
  locateObjects,
  nodeAtOffset,
  pathSegments,
  valueAtPath,
  type LocatedObject,
} from '../core/form/locate';
import {
  clearDraft,
  createDraft,
  isDirty,
  setFieldValue,
  type Draft,
} from '../core/form/draft';
import { formKindForNodeKind, layoutForKind } from '../core/form/layouts';
import { isLegacy, legacyOps, legacyValue, legacyLayout } from '../core/form/legacy';
import { dependencyOps } from '../core/form/dependencies';
import { dropDefaults, prepareLayout } from '../core/form/prepare';
import { resolveOptions } from '../core/form/options';
import { normalizeObjectFilters } from '../core/forms/overrides';
import { normalizeTelemetry, telemetryOps } from '../core/forms/telemetry';
import { parseDocument, formatForLanguage } from '../core/document';
import { createScriptEditor, type ScriptEditor } from './scriptEditor';


const EMPTY_PLAN: RenamePlan = { updates: [], skipped: [] };

/** Имя шаблона-владельца для editPath объекта; null – шаблона-предка нет. */
function templateNameFor(editPath: EditPath, objects: LocatedObject[]): string | null {
  for (const o of objects) {
    if (o.kind !== 'template' || o.editPath.length >= editPath.length) continue;
    let isPrefix = true;
    for (let i = 0; i < o.editPath.length; i++) {
      if (o.editPath[i] !== editPath[i]) {
        isPrefix = false;
        break;
      }
    }
    if (!isPrefix) continue;
    const name = valueAtPath(o.value, 'template');
    return typeof name === 'string' ? name : '';
  }
  return null;
}

/**
 * Переименования из диффа формы (карточка F3): ключ айтема/прототипа/правила
 * LLD, техническое имя шаблона (`template`; `name` – видимое, ссылок не
 * меняет), имя триггера. Старое значение – из документа (текущий текст), как
 * в индексе ссылок; пути – только верхний уровень объекта.
 */
function renameChangesFor(
  located: LocatedObject,
  ops: EditOp[],
  objects: LocatedObject[],
): RenameChange[] {
  const changes: RenameChange[] = [];
  for (const op of ops) {
    // `ops` несут полный путь документа: поле объекта – после `editPath`.
    if (op.kind !== 'set' || op.path.length !== located.editPath.length + 1) continue;
    const field = op.path[located.editPath.length];
    if (typeof field !== 'string') continue;
    const oldValue = valueAtPath(located.value, field);
    const newValue = op.value;
    if (typeof oldValue !== 'string' || typeof newValue !== 'string') continue;
    if (oldValue === '' || newValue === '' || oldValue === newValue) continue;
    switch (located.kind) {
      case 'item':
      case 'item-prototype':
      case 'lld':
      case 'discovery-prototype': {
        if (field !== 'key') break;
        const host = templateNameFor(located.editPath, objects);
        if (host !== null) changes.push({ kind: 'item_key', host, oldValue, newValue });
        break;
      }
      case 'template': {
        if (field === 'template') changes.push({ kind: 'template_name', oldValue, newValue });
        break;
      }
      case 'trigger':
      case 'trigger-prototype': {
        if (field === 'name' || field === 'description') {
          changes.push({ kind: 'trigger_name', oldValue, newValue });
        }
        break;
      }
      default:
        break;
    }
  }
  return changes;
}

/**
 * План обновления ссылок для «Применить»: индекс S2 по исходному тексту,
 * замены – в его координатах; занятые диапазоны правок полей – в `occupied`.
 */
function planRenameUpdates(
  text: string,
  located: LocatedObject,
  ops: EditOp[],
  occupied: EditReplacement[],
): RenamePlan {
  const version = parseDocument(text).version;
  if (version === null) return EMPTY_PLAN;
  const changes = renameChangesFor(located, ops, locateObjects(text));
  if (changes.length === 0) return EMPTY_PLAN;
  return planReferenceUpdates(text, version, changes, {
    occupied: occupied.map((r) => r.range),
  });
}

interface PropertiesProvider {
  handleTreeSelection: (nodeId: string | null) => void;
  /** Показать подсказки для поля формы с фокусом. */
  showSuggestions: () => void;
  handleCursor: (doc: vscodeNs.TextDocument, offset: number) => void;
  handleOpen: (doc: vscodeNs.TextDocument) => void;
  handleChange: (doc: vscodeNs.TextDocument) => void;
  handleClose: (doc: vscodeNs.TextDocument) => void;
  dispose: () => void;
}

export function createPropertiesProvider(
  vscode: typeof import('vscode'),
  extensionPath: string,
): PropertiesProvider & {
  isFieldCursor: (doc: vscodeNs.TextDocument, offset: number) => boolean;
  scriptEditor: ScriptEditor;
} {
  const schemasDir = path.join(extensionPath, 'schemas');

  /** Запросы `edit-script`: узел формы, ждущий результат Apply из вкладки редактора. */
  const scriptRequests = new Map<number, string>();
  const scriptEditor = createScriptEditor(vscode, (requestId, text, final) => {
    const nodeId = scriptRequests.get(requestId);
    if (final) scriptRequests.delete(requestId);
    if (nodeId === undefined || !webview) return;
    void webview.webview.postMessage({
      type: 'script-result',
      requestId,
      nodeId,
      value: text,
      final,
    });
  });

  let activeDoc: vscodeNs.TextDocument | null = null;
  let selectedNode: string | null = null;
  /** Черновики по ID узлов: не теряются при переключении узлов. */
  const drafts = new Map<string, Draft>();
  let webview: vscodeNs.WebviewView | null = null;
  let suppressSync = false;
  /** Куда форма поставила курсор: это перемещение не меняет выбранный объект. */
  let fieldCursor: { doc: vscodeNs.TextDocument; offset: number } | null = null;

  function revealField(nodeId: string, fieldPath: string): void {
    const doc = activeDoc;
    if (!doc) return;
    const found = fieldRange(doc.getText(), nodeId, fieldPath);
    if (!found) return;
    const start = doc.positionAt(found.start);
    const end = doc.positionAt(found.end);
    // Значение в одну строку выделяется целиком, блок – курсор в начало.
    const whole = found.exact && start.line === end.line;
    const selection = new vscode.Selection(start, whole ? end : start);
    fieldCursor = { doc, offset: whole ? found.end : found.start };
    void vscode.window.showTextDocument(doc, {
      selection,
      preserveFocus: true,
      preview: false,
      viewColumn: vscode.window.visibleTextEditors.find((e) => e.document === doc)?.viewColumn,
    });
  }

  function isFieldCursor(doc: vscodeNs.TextDocument, offset: number): boolean {
    if (fieldCursor?.doc === doc && fieldCursor.offset === offset) return true;
    fieldCursor = null;
    return false;
  }

  function currentText(): string {
    return activeDoc ? activeDoc.getText() : '';
  }

  /**
   * Версия Zabbix файла. Определение разбирает весь текст, а нужна версия на
   * каждое `state` (по одному на символ при наборе) – кэшируем до изменения
   * текста (сброс в `handleOpen` / `handleChange`).
   */
  let versionCache: { doc: vscodeNs.TextDocument; version: string | null } | null = null;

  function currentVersion(): string | null {
    if (!activeDoc) return null;
    if (versionCache?.doc !== activeDoc) {
      versionCache = {
        doc: activeDoc,
        version: parseDocument(activeDoc.getText(), activeDoc.languageId).version,
      };
    }
    return versionCache.version;
  }

  function layoutFor(nodeId: string): {
    layout: import('../../docs/contracts/view').FormLayout;
    values: Record<string, FormValue>;
  } | null {
    const located = locateObject(currentText(), nodeId);
    if (!located) return null;
    const kind = formKindForNodeKind(located.kind);
    if (!kind) return null;
    const layout = legacyLayout(layoutForKind(kind)!, currentVersion());
    if (!layout) return null;
    return { layout, values: buildValues(layout, legacyValue(currentText(), located, currentVersion())) };
  }

  function ensureDraft(nodeId: string): Draft {
    const existing = drafts.get(nodeId);
    if (existing) return existing;
    const { values } = layoutFor(nodeId) ?? { values: {} };
    return createDraft(nodeId, currentVersion(), values);
  }

  /**
   * Вид формы по id узла. Правка поля шлёт `state` на каждый символ, а разбор
   * всего файла ради вида узла стоит от 13 мс (25 КБ) до ~400 мс (1,5 МБ):
   * пока текст файла не менялся, вид тот же – кэшируем (сброс в `handleChange`).
   */
  const kindByNode = new Map<string, FormKind>();

  function pushState(): void {
    if (!webview || selectedNode === null) return;
    const draft = drafts.get(selectedNode);
    let kind = kindByNode.get(selectedNode);
    let located: ReturnType<typeof locateObject> = null;
    if (draft === undefined || kind === undefined) {
      located = locateObject(currentText(), selectedNode);
      if (!located) return;
      const found = formKindForNodeKind(located.kind);
      if (!found) return;
      kind = found;
      kindByNode.set(selectedNode, kind);
    }
    const layout = legacyLayout(layoutForKind(kind)!, currentVersion());
    if (!layout) {
      void webview.webview.postMessage({
        type: 'state',
        kind,
        layout: { kind, tabs: [] },
        values: {},
        version: currentVersion(),
        nodeId: selectedNode,
      });
      return;
    }
    const values = draft ? draft.current : buildValues(layout, legacyValue(currentText(), located!, currentVersion()));
    const prepared = prepareLayout(layout, currentText(), selectedNode, currentVersion());
    void webview.webview.postMessage({
      type: 'state',
      kind,
      layout: prepared,
      values,
      version: currentVersion(),
      nodeId: selectedNode,
    });
  }

  function pushDiagnostics(): void {
    if (!webview || selectedNode === null) return;
    // Диагностик по путям пока нет (привязка пути к AST – известная проблема
    // T1/D1): форма получает пустой список. Значки в дереве – аналогично.
    void webview.webview.postMessage({ type: 'diagnostics', entries: [] });
  }



  /** Синхронизировать черновик выбранного узла с новым текстом. */
  function syncSelected(): void {
    if (selectedNode === null) return;
    if (!locateObject(currentText(), selectedNode)) {
      // Объект переименовали в файле: берём тот, на котором стоит курсор.
      const editor = vscode.window.activeTextEditor;
      if (editor && editor.document === activeDoc && editor.selection) {
        handleCursor(editor.document, editor.document.offsetAt(editor.selection.active));
      }
      return;
    }
    // Документ изменён не формой (текст, undo): прав документ.
    drafts.clear();
    pushState();
  }

  function documentValues(nodeId: string): Record<string, FormValue> | null {
    const located = locateObject(currentText(), nodeId);
    if (!located) return null;
    const kind = formKindForNodeKind(located.kind);
    const layout = kind ? legacyLayout(layoutForKind(kind)!, currentVersion()) : null;
    return layout ? buildValues(layout, legacyValue(currentText(), located, currentVersion())) : {};
  }

  function selectNode(nodeId: string | null): void {
    // 5.0/5.2: узел глобального value map открывается вкладкой шаблона.
    if (nodeId?.startsWith('valuemap') && isLegacy(currentVersion())) {
      const template = locateObjects(currentText()).find((o) => o.kind === 'template');
      if (template && locateObject(currentText(), nodeId)?.kind === 'valuemap') {
        selectNode(template.nodeId);
        void webview?.webview.postMessage({ type: 'activate-tab', tab: 'valuemap-tab' });
        return;
      }
    }
    selectedNode = nodeId;
    // Черновик создаётся при первом изменении; состояние формы – из
    // черновика, если он есть, иначе из документа.
    pushState();
    pushDiagnostics();
  }

  function handleTreeSelection(nodeId: string | null): void {
    selectNode(nodeId);
  }

  function handleCursor(doc: vscodeNs.TextDocument, offset: number): void {
    if (activeDoc !== doc) return;
    if (parseDocument(doc.getText(), doc.languageId).version === null) return;
    const nodeId = nodeAtOffset(doc.getText(), offset);
    if (nodeId !== selectedNode) {
      selectNode(nodeId);
    }
  }

  function handleOpen(doc: vscodeNs.TextDocument): void {
    if (parseDocument(doc.getText(), doc.languageId).version === null) return;
    activeDoc = doc;
    kindByNode.clear();
    versionCache = null;
    if (selectedNode === null) {
      const first = buildModel(doc.getText(), schemasDir, formatForLanguage(doc.languageId))
        .roots[0];
      if (first) selectNode(first);
    } else {
      pushState();
    }
  }

  function handleChange(doc: vscodeNs.TextDocument): void {
    if (activeDoc !== doc) return;
    kindByNode.clear(); // текст файла изменился: узлы могли сдвинуться
    versionCache = null;
    if (parseDocument(doc.getText(), doc.languageId).version === null) {
      drafts.clear();
      pushState();
      return;
    }
    if (suppressSync) return;
    syncSelected();
  }

  function handleClose(doc: vscodeNs.TextDocument): void {
    if (activeDoc !== doc) return;
    activeDoc = null;
    drafts.clear();
    selectedNode = null;
    pushState();
  }

  /** Узлы без uuid адресуются по имени: после переименования ID меняется. */
  const renamed = new Map<string, string>();
  let queue: Promise<void> = Promise.resolve();

  function enqueue(nodeId: string, field: string, value: FormValue): void {
    queue = queue
      .then(async () => {
        let id = nodeId;
        while (!locateObject(currentText(), id) && renamed.has(id)) id = renamed.get(id)!;
        if (!locateObject(currentText(), id)) return;
        drafts.set(id, setFieldValue(drafts.get(id) ?? ensureDraft(id), field, value));
        await apply(id);
      })
      .catch((error: unknown) => {
        void vscode.window.showErrorMessage(`Change not written: ${String(error)}`);
      });
  }

  async function apply(nodeId: string): Promise<void> {
    if (!activeDoc) return;
    const draft = drafts.get(nodeId);
    if (!draft || !isDirty(draft)) return;
    const located = locateObject(currentText(), nodeId);
    if (!located) return;

    const kind = formKindForNodeKind(located.kind);
    const layout = kind ? legacyLayout(layoutForKind(kind)!, currentVersion()) : null;
    const edited = layout
      ? dropDefaults(
          prepareLayout(layout, currentText(), nodeId, currentVersion()),
          draft.original,
          draft.current,
        )
      : draft.current;
    const current = normalizeTelemetry(
      draft.original,
      normalizeObjectFilters(draft.original, edited, currentVersion()),
    );
    if (located.kind === 'template') {
      // Пустое или совпадавшее Visible name следует за именем шаблона.
      const before = draft.original['name'];
      const visible = current['name'];
      if (visible === undefined || visible === '' || (visible === before && before === draft.original['template'])) {
        if (before !== undefined) current['name'] = current['template']!;
      }
    }
    const ops = createMissingParents(
      telemetryOps(diffToOps(draft.original, current), draft.original, current),
      located.value,
    ).map((op) => {
      // Пустой объект-ссылку (`valuemap: {}`) не оставляем.
      if (op.kind === 'remove' && (op.path[0] === 'valuemap' || op.path[0] === 'master_item')) {
        op = { kind: 'remove', path: [op.path[0]] };
      }
      const full = [...located.editPath, ...op.path];
      return op.kind === 'set'
        ? { kind: 'set' as const, path: full, value: op.value }
        : { kind: 'remove' as const, path: full };
    });

    const all = legacyOps(currentText(), located, ops, current, draft.original, currentVersion());
    all.push(...dependencyOps(currentText(), located, current, draft.original));
    const result = applyEdits(currentText(), all, { schemasDir, version: currentVersion() });
    if (result.replacements.length === 0) {
      pushState();
      return;
    }

    const doc = activeDoc;
    const edit = new vscode.WorkspaceEdit();
    for (const rep of result.replacements) {
      const range = new vscode.Range(
        doc.positionAt(rep.range.start),
        doc.positionAt(rep.range.end),
      );
      edit.replace(doc.uri, range, rep.newText);
    }

    // F3: ссылки из индекса – в тот же WorkspaceEdit (один Ctrl+Z откатывает
    // и правки полей, и обновления ссылок).
    const plan = planRenameUpdates(currentText(), located, ops, result.replacements);
    for (const u of plan.updates) {
      const range = new vscode.Range(doc.positionAt(u.range.start), doc.positionAt(u.range.end));
      edit.replace(doc.uri, range, u.newText);
    }

    // Изменённое выражение может требовать другого места триггера в файле.
    let final = edit;
    const moved = ops.some(
      (op) =>
        op.path.length === located.editPath.length + 1 &&
        /expression$/.test(String(op.path[located.editPath.length])),
    );
    if (moved) {
      const source = currentText();
      const changes = [...result.replacements, ...plan.updates].sort((x, y) => y.range.start - x.range.start);
      const patched = changes.reduce(
        (text, c) => text.slice(0, c.range.start) + c.newText + text.slice(c.range.end),
        source,
      );
      const relocated = relocateTrigger(patched, nodeId);
      if (relocated !== patched) {
        final = new vscode.WorkspaceEdit();
        final.replace(doc.uri, new vscode.Range(doc.positionAt(0), doc.positionAt(source.length)), relocated);
      }
    }

    suppressSync = true;
    const ok = await vscode.workspace.applyEdit(final);
    suppressSync = false;
    if (!ok) {
      drafts.delete(nodeId);
      pushState();
      void vscode.window.showWarningMessage('Change not written: the document was modified');
      return;
    }

    if (result.skipped.length > 0) {
      const details = result.skipped.map((s) => `${s.path.join('.')} (${s.reason})`).join('; ');
      void vscode.window.showWarningMessage(`Not applied: ${details}`);
    }
    if (plan.updates.length > 0) {
      void vscode.window.showInformationMessage(`References updated: ${plan.updates.length}`);
    }
    if (plan.skipped.length > 0) {
      void vscode.window.showWarningMessage(`References not updated: ${plan.skipped.length}`);
    }

    let id = nodeId;
    if (!locateObject(currentText(), id)) {
      const same = JSON.stringify(located.editPath);
      const moved = locateObjects(currentText()).find((o) => JSON.stringify(o.editPath) === same);
      if (moved) {
        id = moved.nodeId;
        renamed.set(nodeId, id);
        if (selectedNode === nodeId) selectedNode = id;
      }
    }
    const written = documentValues(id);
    drafts.delete(nodeId);
    if (written && result.skipped.length === 0) {
      let rest = createDraft(id, currentVersion(), written);
      for (const [field, value] of Object.entries(draft.current)) {
        if (JSON.stringify(value) !== JSON.stringify(written[field])) {
          rest = setFieldValue(rest, field, value);
        }
      }
      if (isDirty(rest)) drafts.set(id, rest);
    }
    pushState();
    pushDiagnostics();
  }

  function resolveWebviewView(view: vscodeNs.WebviewView): void {
    webview = view;
    view.webview.options = {
      enableScripts: true,
      localResourceRoots: [vscode.Uri.file(extensionPath)],
    };
    view.webview.html = htmlFor(view.webview);

    view.webview.onDidReceiveMessage((raw: unknown) => {
      const msg = raw as WebviewMessage;
      switch (msg.type) {
        case 'ready':
          pushState();
          pushDiagnostics();
          break;
        case 'edit':
          enqueue(msg.nodeId, msg.path, msg.value);
          break;
        case 'edit-script':
          scriptRequests.set(msg.requestId, msg.nodeId);
          void scriptEditor.open({
            requestId: msg.requestId,
            key: `${msg.nodeId}|${msg.key}`,
            name: msg.name,
            ext: msg.ext,
            value: msg.value,
            macros: scopedMacros(currentText(), msg.nodeId),
          });
          break;
        case 'script-sync':
          void scriptEditor.sync(`${msg.nodeId}|${msg.key}`, msg.value);
          break;
        case 'open-valuemaps': {
          const objects = locateObjects(currentText());
          const self = objects.find((o) => o.nodeId === selectedNode);
          const template = objects.find(
            (o) => o.kind === 'template' && o.editPath.every((s, i) => self?.editPath[i] === s),
          );
          if (!template) return;
          selectNode(template.nodeId);
          void view.webview.postMessage({ type: 'activate-tab', tab: 'valuemap-tab' });
          break;
        }
        case 'options': {
          const options = resolveOptions(currentText(), msg.source as OptionSource, msg.query);
          view.webview.postMessage({ type: 'options-result', requestId: msg.requestId, options });
          break;
        }
        case 'reveal': {
          if (msg.path !== null) {
            revealField(msg.nodeId, msg.path);
            break;
          }
          void vscode.commands.executeCommand(
            'zabbix-template-workbench.revealInEditor',
            msg.nodeId,
          );
          break;
        }
      }
    });

    view.onDidDispose(() => {
      if (webview === view) webview = null;
    });
  }

  function htmlFor(webview: vscodeNs.Webview): string {
    const nonce = crypto.randomBytes(16).toString('hex');
    const base = webview.asWebviewUri(vscode.Uri.file(path.join(extensionPath, 'dist', 'webview')));
    const css = (name: string): string =>
      `<link rel="stylesheet" href="${webview.asWebviewUri(vscode.Uri.file(path.join(extensionPath, 'src', 'webview', 'styles', name)))}" />`;
    // H2: строгий CSP – стили только по nonce (CodeMirror монтирует свои
    // style-теги с этим nonce, `EditorView.cspNonce`; webview читает его из
    // meta и передаёт редакторам).
    return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src ${webview.cspSource} 'nonce-${nonce}'; font-src ${webview.cspSource}; img-src ${webview.cspSource} data:; script-src 'nonce-${nonce}';" />
<meta name="zbx-csp-nonce" content="${nonce}" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
${css('themes.css')}
${css('zbx-form.css')}
</head>
<body>
<main class="zbx-form" id="form-root"></main>
<script nonce="${nonce}" src="${base}/properties.js"></script>
</body>
</html>`;
  }

  const provider: vscodeNs.WebviewViewProvider = {
    resolveWebviewView,
  };

  const registration = vscode.window.registerWebviewViewProvider(
    'zabbixTemplateProperties',
    provider,
    {
      webviewOptions: { retainContextWhenHidden: true },
    },
  );

  return {
    handleTreeSelection,
    isFieldCursor,
    showSuggestions: () => void webview?.webview.postMessage({ type: 'suggest' }),
    handleCursor,
    handleOpen,
    handleChange,
    handleClose,
    scriptEditor,
    dispose: () => {
      scriptEditor.dispose();
      registration.dispose();
    },
  };
}
