/**
 * Редактор скриптов шагов препроцессинга в отдельной вкладке VS Code.
 *
 * Скрипт открывается как обычный редактор JavaScript (подсветка, поиск,
 * автодополнение, мультикурсор) над виртуальным файлом `zbx-script:/….js` в
 * памяти. В заголовке вкладки две кнопки: Apply – отдать текст обратно в
 * форму (черновик) и закрыть вкладку, Discard – закрыть без изменений.
 * Поле в форме и вкладка синхронизируются в обе стороны, пока вкладка
 * открыта: правка в одном сразу видна в другом. Apply оставляет текущий
 * скрипт и закрывает вкладку, Discard возвращает значение, бывшее при
 * открытии. Закрытие вкладки крестиком просто прекращает синхронизацию
 * (текущий скрипт остаётся в форме). Файла на диске нет.
 */
import { scriptMacros } from './scriptComplete';
import type * as vscodeNs from 'vscode';

export const SCRIPT_SCHEME = 'zbx-script';
export const SCRIPT_APPLY_COMMAND = 'zabbix-template-workbench.script.apply';
export const SCRIPT_DISCARD_COMMAND = 'zabbix-template-workbench.script.discard';

/** Запрос на открытие скрипта (из webview формы). */
export interface ScriptRequest {
  requestId: number;
  /** Устойчивый ключ шага: повторный клик по тому же шагу показывает ту же вкладку. */
  key: string;
  /** Имя вкладки без расширения (`item-key-step-1`). */
  name: string;
  value: string;
  /** Расширение файла вкладки (подсветка), по умолчанию `js`. */
  ext?: string;
  /** LLD-макросы объекта, которому принадлежит поле. */
  macros?: string[];
}

export interface ScriptEditor {
  open(request: ScriptRequest): Promise<void>;
  /** Правка в поле формы: обновить открытую вкладку шага `key` (если она есть). */
  sync(key: string, value: string): Promise<void>;
  /** Правка в самой вкладке: отдать форме (с задержкой на серию нажатий). */
  handleChange(doc: vscodeNs.TextDocument): void;
  apply(target?: unknown): Promise<void>;
  discard(target?: unknown): Promise<void>;
  handleClose(doc: vscodeNs.TextDocument): void;
  dispose(): void;
}

interface Session {
  requestId: number;
  key: string;
  /** Вкладка открывается (асинхронно): повторные клики ждут её, а не открывают вторую. */
  ready: Promise<void>;
  /** Скрипт на момент открытия: Discard возвращает его. */
  initial: string;
  /** Последний текст, о котором знают обе стороны (защита от эха синхронизации). */
  lastText: string;
  timer?: ReturnType<typeof setTimeout>;
}

/** Пауза после последней правки во вкладке перед отправкой в форму. */
const LIVE_DELAY_MS = 120;

/**
 * Минимальный изменившийся фрагмент между двумя текстами: общий префикс и
 * суффикс не трогаем. `[start, endBefore)` в старом тексте заменяется на
 * `[start, endAfter)` нового.
 */
export function changedSpan(
  before: string,
  after: string,
): { start: number; endBefore: number; endAfter: number } {
  const max = Math.min(before.length, after.length);
  let start = 0;
  while (start < max && before.charCodeAt(start) === after.charCodeAt(start)) start++;
  let endBefore = before.length;
  let endAfter = after.length;
  while (
    endBefore > start &&
    endAfter > start &&
    before.charCodeAt(endBefore - 1) === after.charCodeAt(endAfter - 1)
  ) {
    endBefore--;
    endAfter--;
  }
  // Не режем суррогатную пару (эмодзи) пополам.
  const isHigh = (c: number): boolean => c >= 0xd800 && c <= 0xdbff;
  const isLow = (c: number): boolean => c >= 0xdc00 && c <= 0xdfff;
  if (start > 0 && isHigh(before.charCodeAt(start - 1))) start--;
  if (endBefore < before.length && isLow(before.charCodeAt(endBefore))) {
    endBefore++;
    endAfter++;
  }
  return { start, endBefore, endAfter };
}

/** Имя файла вкладки: безопасные символы, не пустое, не длиннее 60. */
export function scriptFileName(name: string, ext = 'js'): string {
  const safe = name
    .replace(/[^A-Za-z0-9._-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);
  return `${safe === '' ? 'script' : safe}.${ext}`;
}

export function createScriptEditor(
  vscode: typeof import('vscode'),
  /**
   * Текст скрипта – форме (в webview – `script-result`): `final === false` –
   * промежуточная правка во вкладке, `true` – Apply/Discard (вкладка закрыта).
   */
  onResult: (requestId: number, text: string, final: boolean) => void,
): ScriptEditor {
  const encoder = new TextEncoder();
  const decoder = new TextDecoder();
  const files = new Map<string, Uint8Array>();
  const sessions = new Map<string, Session>(); // ключ – uri.toString()
  const changes = new vscode.EventEmitter<vscodeNs.FileChangeEvent[]>();

  const stat = (uri: vscodeNs.Uri): vscodeNs.FileStat => {
    if (uri.path === '/') {
      return { type: vscode.FileType.Directory, ctime: 0, mtime: 0, size: 0 };
    }
    const data = files.get(uri.path);
    if (data === undefined) throw vscode.FileSystemError.FileNotFound(uri);
    return { type: vscode.FileType.File, ctime: 0, mtime: Date.now(), size: data.byteLength };
  };

  const provider: vscodeNs.FileSystemProvider = {
    onDidChangeFile: changes.event,
    watch: () => new vscode.Disposable(() => undefined),
    stat,
    readDirectory: () => [...files.keys()].map((p) => [p.slice(1), vscode.FileType.File]),
    createDirectory: () => undefined,
    readFile: (uri) => {
      const data = files.get(uri.path);
      if (data === undefined) throw vscode.FileSystemError.FileNotFound(uri);
      return data;
    },
    writeFile: (uri, content) => {
      files.set(uri.path, content);
      changes.fire([{ type: vscode.FileChangeType.Changed, uri }]);
    },
    delete: (uri) => {
      files.delete(uri.path);
    },
    rename: () => {
      throw vscode.FileSystemError.NoPermissions('rename');
    },
  };
  const registration = vscode.workspace.registerFileSystemProvider(SCRIPT_SCHEME, provider, {
    isCaseSensitive: true,
  });

  /** Какая сессия имеется в виду: Uri из заголовка вкладки или активный редактор. */
  function sessionFor(target: unknown): { key: string; uri: vscodeNs.Uri } | null {
    const candidate =
      target !== null && typeof target === 'object' && 'scheme' in target
        ? (target as vscodeNs.Uri)
        : vscode.window.activeTextEditor?.document.uri;
    if (candidate === undefined || candidate.scheme !== SCRIPT_SCHEME) return null;
    const key = candidate.toString();
    return sessions.has(key) ? { key, uri: candidate } : null;
  }

  /** Закрыть вкладку без вопроса «Сохранить?» (правки либо отданы, либо отброшены). */
  async function closeEditor(uri: vscodeNs.Uri): Promise<void> {
    const doc = await vscode.workspace.openTextDocument(uri);
    await vscode.window.showTextDocument(doc, { preview: false });
    await vscode.commands.executeCommand('workbench.action.revertAndCloseActiveEditor');
  }

  function forget(uri: vscodeNs.Uri): void {
    const session = sessions.get(uri.toString());
    if (session?.timer !== undefined) clearTimeout(session.timer);
    sessions.delete(uri.toString());
    files.delete(uri.path);
  }

  /** Колонка, в которой вкладка с `uri` уже открыта (`undefined` – не открыта). */
  function columnOf(uri: vscodeNs.Uri): vscodeNs.ViewColumn | undefined {
    const text = uri.toString();
    for (const group of vscode.window.tabGroups?.all ?? []) {
      for (const tab of group.tabs) {
        const input = tab.input as { uri?: vscodeNs.Uri } | undefined;
        if (input?.uri?.toString() === text) return group.viewColumn;
      }
    }
    return vscode.window.visibleTextEditors.find((e) => e.document.uri.toString() === text)
      ?.viewColumn;
  }

  /**
   * Показать вкладку: уже открытую – в её же группе (иначе `Beside` открыл бы
   * второй редактор того же файла), новую – рядом с формой.
   */
  async function reveal(uri: vscodeNs.Uri): Promise<void> {
    const doc = await vscode.workspace.openTextDocument(uri);
    await vscode.window.showTextDocument(doc, {
      viewColumn: columnOf(uri) ?? vscode.ViewColumn.Beside,
      preview: false,
    });
  }

  async function open(request: ScriptRequest): Promise<void> {
    // Тот же шаг уже открыт (или открывается) – одна вкладка на шаг: показываем её.
    for (const [uriText, session] of sessions) {
      if (session.key !== request.key) continue;
      session.requestId = request.requestId; // результат Apply – на последний запрос
      await session.ready;
      if (sessions.get(uriText) === session) {
        await reveal(vscode.Uri.parse(uriText));
        return;
      }
      break; // за время ожидания вкладку закрыли – открываем заново
    }

    let fileName = scriptFileName(request.name, request.ext);
    if (files.has(`/${fileName}`)) {
      fileName = scriptFileName(`${request.name}-${request.requestId}`, request.ext);
    }
    const uri = vscode.Uri.parse(`${SCRIPT_SCHEME}:/${fileName}`);
    files.set(uri.path, encoder.encode(request.value));
    const session: Session = {
      requestId: request.requestId,
      key: request.key,
      ready: reveal(uri),
      initial: request.value,
      lastText: request.value,
    };
    sessions.set(uri.toString(), session); // до первого await: гонки быстрых кликов нет
    scriptMacros.set(uri.toString(), request.macros ?? []);
    await session.ready;
  }

  async function apply(target?: unknown): Promise<void> {
    const found = sessionFor(target);
    if (found === null) return;
    const session = sessions.get(found.key)!;
    const doc = vscode.workspace.textDocuments.find((d) => d.uri.toString() === found.key);
    const text = doc
      ? doc.getText()
      : decoder.decode(files.get(found.uri.path) ?? new Uint8Array());
    forget(found.uri);
    onResult(session.requestId, text, true);
    await closeEditor(found.uri);
  }

  /** Discard: форме возвращается скрипт, бывший при открытии вкладки. */
  async function discard(target?: unknown): Promise<void> {
    const found = sessionFor(target);
    if (found === null) return;
    const session = sessions.get(found.key)!;
    forget(found.uri);
    onResult(session.requestId, session.initial, true);
    await closeEditor(found.uri);
  }

  async function sync(key: string, value: string): Promise<void> {
    for (const [uriText, session] of sessions) {
      if (session.key !== key || session.lastText === value) continue;
      session.lastText = value;
      const uri = vscode.Uri.parse(uriText);
      const doc = vscode.workspace.textDocuments.find((d) => d.uri.toString() === uriText);
      if (!doc) {
        files.set(uri.path, encoder.encode(value));
        continue;
      }
      const before = doc.getText();
      if (before === value) continue;
      // Заменяем только изменившуюся середину: не сбиваем курсор и историю
      // отмены во вкладке и не гоняем весь скрипт на каждую букву.
      const { start, endBefore, endAfter } = changedSpan(before, value);
      const edit = new vscode.WorkspaceEdit();
      edit.replace(
        uri,
        new vscode.Range(doc.positionAt(start), doc.positionAt(endBefore)),
        value.slice(start, endAfter),
      );
      await vscode.workspace.applyEdit(edit);
    }
  }

  function handleChange(doc: vscodeNs.TextDocument): void {
    if (doc.uri.scheme !== SCRIPT_SCHEME) return;
    const uriText = doc.uri.toString();
    const session = sessions.get(uriText);
    if (session === undefined || doc.getText() === session.lastText) return; // эхо нашей же правки
    if (session.timer !== undefined) clearTimeout(session.timer);
    session.timer = setTimeout(() => {
      session.timer = undefined;
      if (sessions.get(uriText) !== session) return;
      const text = doc.getText();
      if (text === session.lastText) return;
      session.lastText = text;
      onResult(session.requestId, text, false);
    }, LIVE_DELAY_MS);
  }

  function handleClose(doc: vscodeNs.TextDocument): void {
    if (doc.uri.scheme === SCRIPT_SCHEME) forget(doc.uri); // закрыли крестиком = Discard
  }

  return {
    open,
    sync,
    handleChange,
    apply,
    discard,
    handleClose,
    dispose: () => {
      for (const session of sessions.values()) {
        if (session.timer !== undefined) clearTimeout(session.timer);
      }
      registration.dispose();
      changes.dispose();
      sessions.clear();
      files.clear();
    },
  };
}
