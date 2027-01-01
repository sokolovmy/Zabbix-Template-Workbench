// Минимальный поддельный модуль `vscode` для проверки проводки расширения без Electron.
// Записывает обращения к API; неизвестные части API возвращают заглушки.
export interface Call {
  path: string;
  args: unknown[];
}
export const calls: Call[] = [];
export const handlers = new Map<string, Array<(...a: unknown[]) => unknown>>();
export const diagnostics = new Map<string, unknown[]>();
export const documents: FakeDocument[] = [];
export const treeReveals: Array<{ element: any; options: any }> = [];
export const shown: Array<{ doc: FakeDocument; options: any }> = [];

function stub(path: string): any {
  const f = function () {};
  return new Proxy(f, {
    get(_t, p) {
      if (p === 'then') return undefined;
      if (p === Symbol.toPrimitive) return () => path;
      if (p === 'dispose') return () => {};
      return stub(`${path}.${String(p)}`);
    },
    apply(_t, _this, args) {
      calls.push({ path, args });
      return stub(`${path}()`);
    },
    construct(_t, args) {
      calls.push({ path: `new ${path}`, args });
      return stub(`${path}()`);
    },
  });
}

export class Position {
  constructor(
    public line: number,
    public character: number,
  ) {}
}
export class Range {
  start: Position;
  end: Position;
  constructor(a: Position | number, b: Position | number, c?: number, d?: number) {
    if (typeof a === 'number') {
      this.start = new Position(a, b as number);
      this.end = new Position(c ?? 0, d ?? 0);
    } else {
      this.start = a;
      this.end = b as Position;
    }
  }
}
export class Selection extends Range {
  active = this.start;
}
export class Uri {
  constructor(
    public scheme: string,
    public fsPath: string,
  ) {}
  static file(p: string): Uri {
    return new Uri('file', p);
  }
  static parse(text: string): Uri {
    const m = /^([a-z][\w+.-]*):(?:\/\/)?(.*)$/i.exec(text)!;
    return new Uri(m[1]!, m[2]!);
  }
  get path(): string {
    return this.fsPath;
  }
  toString(): string {
    return `${this.scheme}://${this.fsPath}`;
  }
}
export class Disposable {
  constructor(private fn: () => void = () => {}) {}
  dispose(): void {
    this.fn();
  }
  static from(...d: Array<{ dispose(): void }>): Disposable {
    return new Disposable(() => d.forEach((x) => x.dispose()));
  }
}
export class EventEmitter<T> {
  private ls: Array<(e: T) => void> = [];
  event = (l: (e: T) => void) => {
    this.ls.push(l);
    return new Disposable();
  };
  fire(e: T): void {
    this.ls.forEach((l) => l(e));
  }
  dispose(): void {}
}
export class Diagnostic {
  source?: string;
  code?: unknown;
  constructor(
    public range: Range,
    public message: string,
    public severity: number = 0,
  ) {}
}
export class TreeItem {
  constructor(
    public label: unknown,
    public collapsibleState?: number,
  ) {}
}
export class CodeAction {
  edit?: unknown;
  diagnostics?: unknown[];
  isPreferred?: boolean;
  constructor(
    public title: string,
    public kind?: unknown,
  ) {}
}
export class WorkspaceEdit {
  ops: unknown[] = [];
  replace(...a: unknown[]): void {
    this.ops.push(['replace', ...a]);
  }
  insert(...a: unknown[]): void {
    this.ops.push(['insert', ...a]);
  }
  delete(...a: unknown[]): void {
    this.ops.push(['delete', ...a]);
  }
}

/** Webview-представление (X2c): сообщения формы и обработчик сообщений. */
export class FakeWebviewView {
  messages: unknown[] = [];
  messageHandler: ((m: unknown) => unknown) | null = null;
  webview = {
    options: undefined as unknown,
    html: '',
    postMessage: (m: unknown): boolean => {
      this.messages.push(m);
      return true;
    },
    onDidReceiveMessage: (cb: (m: unknown) => unknown): Disposable => {
      this.messageHandler = cb;
      return new Disposable();
    },
    cspSource: 'https://*.vscode-cdn.net',
    asWebviewUri: (u: unknown): unknown => ({
      toString: () =>
        `https://file%2B.vscode-resource.vscode-cdn.net${(u as { fsPath: string }).fsPath}`,
    }),
  };
  onDidDispose(_cb: () => void): Disposable {
    return new Disposable();
  }
}

export const webviews: FakeWebviewView[] = [];
export const appliedEdits: WorkspaceEdit[] = [];
export class SemanticTokensLegend {
  constructor(
    public tokenTypes: string[],
    public tokenModifiers: string[] = [],
  ) {}
}
export class SemanticTokensBuilder {
  tokens: number[][] = [];
  constructor(public legend?: unknown) {}
  push(...a: number[]): void {
    this.tokens.push(a);
  }
  build(): { data: number[] } {
    return { data: this.tokens.flat() };
  }
}
export class CompletionItem {
  constructor(
    public label: unknown,
    public kind?: number,
  ) {}
}
export class MarkdownString {
  constructor(public value = '') {}
  appendMarkdown(s: string): void {
    this.value += s;
  }
}
export class SemanticTokens {
  constructor(public data: number[] = []) {}
}
export class Hover {
  constructor(public contents: unknown) {}
}
export class ThemeColor {
  constructor(public id: string) {}
}

export class ThemeIcon {
  constructor(
    public id: string,
    public color?: ThemeColor,
  ) {}
}

export class FakeDocument {
  version = 1;
  constructor(
    public languageId: string,
    public text: string,
    public scheme = 'file',
    public name = 'doc',
  ) {
    this.uri = new Uri(scheme, `/tmp/${name}.${languageId}`);
  }
  uri: Uri;
  getText(): string {
    return this.text;
  }
  offsetAt(p: Position): number {
    const lines = this.text.split('\n');
    let o = 0;
    for (let i = 0; i < p.line; i++) o += lines[i].length + 1;
    return o + p.character;
  }
  positionAt(o: number): Position {
    const before = this.text.slice(0, o).split('\n');
    return new Position(before.length - 1, before[before.length - 1].length);
  }
  getWordRangeAtPosition(p: Position): Range {
    const line = this.text.split('\n')[p.line] ?? '';
    const isWord = (c: string) => /[\w.-]/.test(c);
    let s = p.character;
    let e = p.character;
    while (s > 0 && isWord(line[s - 1])) s--;
    while (e < line.length && isWord(line[e])) e++;
    return new Range(new Position(p.line, s), new Position(p.line, e));
  }
  get lineCount(): number {
    return this.text.split('\n').length;
  }
}

function event(name: string) {
  return (l: (...a: unknown[]) => unknown) => {
    const list = handlers.get(name) ?? [];
    list.push(l);
    handlers.set(name, list);
    return new Disposable();
  };
}

export const providers: Array<{ kind: string; selector: unknown }> = [];

export const languages = {
  createDiagnosticCollection: (name?: string) => ({
    name,
    set: (uri: Uri, d: unknown[]) => diagnostics.set(uri.toString(), d),
    delete: (uri: Uri) => diagnostics.delete(uri.toString()),
    clear: () => diagnostics.clear(),
    dispose: () => {},
  }),
  registerCompletionItemProvider: (selector: unknown, p: unknown) => {
    providers.push({ kind: 'completion', selector });
    handlers.set('completion', [p as never]);
    return new Disposable();
  },
  registerHoverProvider: (selector: unknown, p: unknown) => {
    providers.push({ kind: 'hover', selector });
    handlers.set('hover', [p as never]);
    return new Disposable();
  },
  registerCodeActionsProvider: (selector: unknown, p: unknown) => {
    providers.push({ kind: 'codeAction', selector });
    handlers.set('codeAction', [p as never]);
    return new Disposable();
  },
  registerDocumentSemanticTokensProvider: (selector: unknown, p: unknown) => {
    providers.push({ kind: 'semanticTokens', selector });
    handlers.set('semanticTokens', [p as never]);
    return new Disposable();
  },
};

/** Выполненные `commands.executeCommand` (id и аргументы). */
/** Группы вкладок (`window.tabGroups.all`): `showTextDocument` кладёт документ в `viewColumn`. */
export const tabGroups: {
  all: Array<{ viewColumn: number; tabs: Array<{ input: { uri: Uri } }> }>;
} = {
  all: [],
};

export const executed: Array<{ id: string; args: unknown[] }> = [];
export const commands = {
  registerCommand: (id: string, fn: (...a: unknown[]) => unknown) => {
    handlers.set(`command:${id}`, [fn]);
    return new Disposable();
  },
  executeCommand: async (id: string, ...args: unknown[]) => {
    executed.push({ id, args });
    return undefined;
  },
};

export const FileType = { Unknown: 0, File: 1, Directory: 2 };
export const FileChangeType = { Changed: 1, Created: 2, Deleted: 3 };
export class FileSystemError extends Error {
  static FileNotFound(u?: unknown): FileSystemError {
    return new FileSystemError(`FileNotFound ${String(u)}`);
  }
  static NoPermissions(m?: string): FileSystemError {
    return new FileSystemError(`NoPermissions ${m ?? ''}`);
  }
}
/** Зарегистрированные FileSystemProvider по схеме. */
export const fsProviders = new Map<string, any>();

export const workspace = {
  get textDocuments() {
    return documents;
  },
  onDidOpenTextDocument: event('open'),
  onDidChangeTextDocument: event('change'),
  onDidCloseTextDocument: event('close'),
  onDidChangeConfiguration: event('config'),
  getConfiguration: () => ({ get: (_k: string, d?: unknown) => d }),
  applyEdit: async (edit: WorkspaceEdit) => {
    appliedEdits.push(edit);
    // Правки применяются к тексту документа (как в VS Code).
    // Позиции всех замен считаются от исходного текста, поэтому идём с конца.
    for (const doc of documents) {
      const own = (edit.ops as Array<[string, Uri, Range, string]>)
        .filter(([kind, uri]) => kind === 'replace' && uri?.toString() === doc.uri.toString())
        .map(([, , range, text]) => ({
          start: doc.offsetAt(range.start),
          end: doc.offsetAt(range.end),
          text,
        }))
        .sort((x, y) => y.start - x.start);
      if (own.length === 0) continue;
      for (const r of own) doc.text = doc.text.slice(0, r.start) + r.text + doc.text.slice(r.end);
      for (const h of handlers.get('change') ?? []) await h({ document: doc });
    }
    return true;
  },
  registerFileSystemProvider: (scheme: string, provider: unknown) => {
    fsProviders.set(scheme, provider);
    return new Disposable(() => fsProviders.delete(scheme));
  },
  openTextDocument: async (uri: Uri) => {
    const existing = documents.find((d) => d.uri.toString() === uri.toString());
    if (existing) return existing;
    const provider = fsProviders.get(uri.scheme);
    if (!provider) throw new Error(`no provider for ${uri.scheme}`);
    const text = new TextDecoder().decode(provider.readFile(uri));
    const doc = new FakeDocument('javascript', text, uri.scheme, uri.fsPath);
    doc.uri = uri;
    documents.push(doc);
    for (const h of handlers.get('open') ?? []) await h(doc);
    return doc;
  },
};

export const window = new Proxy(
  {
    onDidChangeActiveTextEditor: event('activeEditor'),
    onDidChangeTextEditorSelection: event('selection'),
    createTreeView: () => ({
      onDidChangeSelection: event('treeSelection'),
      onDidExpandElement: event('treeExpand'),
      onDidCollapseElement: event('treeCollapse'),
      onDidChangeVisibility: event('treeVisibility'),
      reveal: async (element: unknown, options: unknown) => {
        treeReveals.push({ element, options });
      },
      dispose: () => {},
      selection: [],
      visible: true,
    }),
    tabGroups,
    showTextDocument: async (doc: FakeDocument, options: { viewColumn?: number } | undefined) => {
      shown.push({ doc, options });
      // Как в VS Code: документ появляется вкладкой в запрошенной колонке
      // (Beside = следующая группа), даже если он уже открыт в другой.
      const col = options?.viewColumn === -2 ? 2 : (options?.viewColumn ?? 1);
      let group = tabGroups.all.find((g) => g.viewColumn === col);
      if (!group) tabGroups.all.push((group = { viewColumn: col, tabs: [] }));
      // В той же группе уже открытая вкладка просто активируется (дубля нет).
      if (!group.tabs.some((t) => String(t.input.uri) === String(doc.uri))) {
        group.tabs.push({ input: { uri: doc.uri } });
      }
      return { document: doc };
    },
    registerTreeDataProvider: () => new Disposable(),
    registerWebviewViewProvider: (id: string, provider: unknown) => {
      const view = new FakeWebviewView();
      webviews.push(view);
      (provider as { resolveWebviewView(v: FakeWebviewView): void }).resolveWebviewView(view);
      return new Disposable();
    },
    showInformationMessage: async () => undefined,
    showWarningMessage: async () => undefined,
    showErrorMessage: async () => undefined,
    get activeTextEditor() {
      return undefined;
    },
    visibleTextEditors: [],
  } as Record<string, unknown>,
  {
    get(t, p: string) {
      return p in t ? t[p] : stub(`window.${p}`);
    },
  },
);

export const DiagnosticSeverity = { Error: 0, Warning: 1, Information: 2, Hint: 3 };
export const TreeItemCollapsibleState = { None: 0, Collapsed: 1, Expanded: 2 };
export const CompletionItemKind = new Proxy({}, { get: (_t, p) => String(p).length });
export const CodeActionKind = { QuickFix: 'quickfix', Empty: '' };
export const ViewColumn = { One: 1, Two: 2, Beside: -2 };
export const TextEditorRevealType = { InCenter: 2, Default: 0 };
export const StatusBarAlignment = { Left: 1, Right: 2 };

export default stub('vscode');
