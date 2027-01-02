/**
 * TreeView дерева объектов (T1): представление модели (контракт T1) в панели
 * VS Code. Раскрытие и выделение сохраняются после правок (ID стабильны),
 * поиск по имени, значки ошибок, переход к тексту и обратно.
 */
import { schemasDirOf } from '../core/schema/load';
import * as path from 'node:path';
import {
  EventEmitter,
  Range,
  ThemeColor,
  ThemeIcon,
  TreeItem,
  TreeItemCollapsibleState,
} from 'vscode';
import type * as vscodeNs from 'vscode';
import type { ModelNode, TemplateModel } from '../contracts/model';
import { buildModel, attachDiagnostics } from '../core/model/model';
import { validateDocumentCore } from './diagnostics';
import { parseDocument, formatForLanguage } from '../core/document';
import { nodeAtOffset } from '../core/form/locate';

const SEVERITY = ['NOT_CLASSIFIED', 'INFO', 'WARNING', 'AVERAGE', 'HIGH', 'DISASTER'];
const SEVERITY_COLOR = ['notClassified', 'information', 'warning', 'average', 'high', 'disaster'];

/** Иконки по типу узла (Codicon-имена). */
const KIND_ICON: Record<string, string> = {
  'templates-root': 'folder-library',
  'valuemaps-root': 'symbol-namespace',
  'template': 'symbol-object',
  'items': 'symbol-misc',
  'item': 'pulse',
  'triggers': 'symbol-event',
  'trigger': 'symbol-event',
  'lld': 'symbol-misc',
  'item-prototypes': 'symbol-misc',
  'item-prototype': 'pulse',
  'trigger-prototypes': 'symbol-event',
  'trigger-prototype': 'symbol-event',
  'host-prototypes': 'symbol-object',
  'host-prototype': 'symbol-object',
  'discovery-prototypes': 'symbol-misc',
  'discovery-prototype': 'symbol-misc',
  'valuemap': 'symbol-namespace',
};

export interface TreeProvider {
  document: () => vscodeNs.TextDocument | null;
  refresh: () => void;
  /** Раскрыть узел в дереве (с предками) и выделить. */
  reveal: (id: string) => Promise<void>;
  /** Перейти к тексту узла в редакторе (выделить диапазон). */
  revealToText: (id: string) => void;
  /** Курсор в тексте → выделить узел в дереве (без перехвата фокуса). */
  revealFromCursor: (doc: vscodeNs.TextDocument, offset: number) => void;
  /** Активным становится другой документ редактора. */
  handleActiveEditor: (doc: vscodeNs.TextDocument | undefined) => void;
  handleOpen: (doc: vscodeNs.TextDocument) => void;
  handleChange: (doc: vscodeNs.TextDocument) => void;
  handleClose: (doc: vscodeNs.TextDocument) => void;
  /** Регистрация колбэка выделения узла (курсор выделяет узел → форма). */
  onDidSelect: (cb: (nodeId: string | null) => void) => void;
  dispose: () => void;
}

export function createTreeProvider(
  vscode: typeof import('vscode'),
  extensionPath: string,
): TreeProvider {
  const schemasDir = schemasDirOf(extensionPath);

  let activeDoc: vscodeNs.TextDocument | null = null;
  let model: TemplateModel | null = null;
  const expanded = new Set<string>();

  function nodeById(id: string): ModelNode | undefined {
    return model?.nodes.get(id);
  }

  function roots(): ModelNode[] {
    if (!model) return [];
    return model.roots.map((id) => model!.nodes.get(id)!).filter(Boolean);
  }

  function toTreeItem(node: ModelNode): vscodeNs.TreeItem {
    const item = new TreeItem(
      node.label,
      node.children.length > 0 ? TreeItemCollapsibleState.Collapsed : TreeItemCollapsibleState.None,
    );
    item.id = node.id;
    item.iconPath = new ThemeIcon(
      node.diagnostics.length > 0 ? 'warning' : (KIND_ICON[node.kind] ?? 'symbol-misc'),
      // XML и JSON 5.x хранят severity числом.
      node.priority === undefined
        ? undefined
        : new ThemeColor(
            `zabbixTemplate.severity.${SEVERITY_COLOR[Number(node.priority)] ?? SEVERITY_COLOR[SEVERITY.indexOf(node.priority)]}`,
          ),
    );
    // Ширина дерева расширению недоступна: в подсказке всегда полное имя.
    item.tooltip = [node.label, ...node.diagnostics].join('\n');
    // узлы-секции (range null) – отдельный contextValue: «Удалить объект»
    // показывается только на реальных объектах (у секции «LLD» тот же
    // kind, что и у правила LLD)
    item.contextValue = node.range === null ? `${node.kind}-section` : node.kind;
    // Команда есть у каждого узла: с ней VS Code по одиночному клику только
    // выделяет ветку, а раскрывает её двойным (или стрелкой). У секций
    // переходить некуда – `revealToText` ничего не делает.
    item.command = {
      command: 'zabbix-template-workbench.revealInEditor',
      title: 'Go to text',
      arguments: [node.id],
    };
    return item;
  }

  const dataChanged = new EventEmitter<ModelNode | undefined>();
  const provider: vscodeNs.TreeDataProvider<ModelNode> = {
    onDidChangeTreeData: dataChanged.event,
    getChildren: (node?: ModelNode) =>
      node
        ? node.children.map((id) => nodeById(id)).filter((n): n is ModelNode => n !== undefined)
        : roots(),
    getParent: (node: ModelNode) => (node.parent ? nodeById(node.parent) : undefined),
    getTreeItem: (node: ModelNode) => toTreeItem(node),
  };

  const tree = vscode.window.createTreeView<ModelNode>('zabbixTemplateTree', {
    treeDataProvider: provider,
  });

  function rebuild(doc: vscodeNs.TextDocument): void {
    const text = doc.getText();
    const m = buildModel(text, schemasDir, formatForLanguage(doc.languageId));
    const { diagnostics } = validateDocumentCore(text, schemasDir);
    attachDiagnostics(m, diagnostics);
    const stillExpanded = new Set<string>();
    for (const id of expanded) {
      if (m.nodes.has(id)) stillExpanded.add(id);
    }
    expanded.clear();
    model = m;
    for (const id of stillExpanded) {
      expanded.add(id);
      expandDescendants(id);
    }
    dataChanged.fire(undefined);
  }

  function expandDescendants(id: string): void {
    const node = nodeById(id);
    if (!node) return;
    for (const childId of node.children) {
      expanded.add(childId);
      expandDescendants(childId);
    }
  }

  tree.onDidExpandElement((e) => {
    if (e.element) expanded.add(e.element.id);
  });
  tree.onDidCollapseElement((e) => {
    if (e.element) expanded.delete(e.element.id);
  });

  let selectCb: ((nodeId: string | null) => void) | null = null;
  tree.onDidChangeSelection((e) => {
    if (selectCb) selectCb(e.selection.length > 0 ? e.selection[0].id : null);
  });

  /** Документ, по которому построено дерево: с ним работает его контекстное меню. */
  const document = (): vscodeNs.TextDocument | null => activeDoc;

  function handleOpen(doc: vscodeNs.TextDocument): void {
    if (parseDocument(doc.getText(), doc.languageId).version === null) return;
    activeDoc = doc;
    rebuild(doc);
  }

  function handleChange(doc: vscodeNs.TextDocument): void {
    if (activeDoc !== doc) return;
    if (parseDocument(doc.getText(), doc.languageId).version === null) {
      model = null;
      dataChanged.fire(undefined);
      return;
    }
    rebuild(doc);
  }

  function handleClose(doc: vscodeNs.TextDocument): void {
    if (activeDoc !== doc) return;
    activeDoc = null;
    model = null;
    expanded.clear();
    dataChanged.fire(undefined);
  }

  function refresh(): void {
    if (activeDoc) rebuild(activeDoc);
    else dataChanged.fire(undefined);
  }

  async function reveal(id: string): Promise<void> {
    if (!model) return;
    const node = model.nodes.get(id);
    if (!node) return;
    let current = node.parent;
    while (current) {
      expanded.add(current);
      current = model.nodes.get(current)?.parent ?? null;
    }
    dataChanged.fire(undefined);
    await tree.reveal(node, { select: true, focus: true, expand: true });
  }

  function revealToText(id: string): void {
    if (!model || !activeDoc) return;
    const node = model.nodes.get(id);
    if (!node || !node.range) return;
    const doc = activeDoc;
    // Строка, на которой стоит имя объекта: выделяется целиком, курсор в её начале.
    const start = doc.positionAt(node.range.start);
    const text = doc.getText();
    const eol = text.indexOf('\n', node.range.start);
    const lineEnd = doc.positionAt(eol === -1 ? text.length : eol);
    const selection = new Range(start, lineEnd.line === start.line ? lineEnd : start);
    void vscode.window.showTextDocument(doc, {
      selection,
      preserveFocus: true,
      preview: false,
      viewColumn:
        vscode.window.activeTextEditor?.document === doc
          ? vscode.window.activeTextEditor.viewColumn
          : undefined,
    });
  }

  let cursorTimer: ReturnType<typeof setTimeout> | undefined;
  let lastCursorNode: string | null = null;

  // При запуске дерево ещё не видно: запоминаем курсор и раскрываем позже.
  let pending: [vscodeNs.TextDocument, number] | null = null;
  tree.onDidChangeVisibility?.((e) => {
    if (!e.visible || !pending) return;
    lastCursorNode = null;
    revealFromCursor(...pending);
  });

  function revealFromCursor(doc: vscodeNs.TextDocument, offset: number): void {
    pending = [doc, offset];
    if (!model || activeDoc !== doc || !tree.visible) return;
    clearTimeout(cursorTimer);
    cursorTimer = setTimeout(() => {
      if (!model || activeDoc !== doc) return;
      const id = nodeAtOffset(doc.getText(), offset);
      if (id === null || id === lastCursorNode) return;
      const node = model.nodes.get(id);
      if (!node) return;
      lastCursorNode = id;
      // Клик по узлу сам переводит курсор на него – узел уже выделен.
      if (tree.selection?.[0]?.id === id) return;
      Promise.resolve(tree.reveal(node, { select: true, focus: false, expand: false })).catch(
        () => {
          lastCursorNode = null;
        },
      );
    }, 120);
  }

  function handleActiveEditor(doc: vscodeNs.TextDocument | undefined): void {
    if (!doc || doc === activeDoc) return;
    if (parseDocument(doc.getText(), doc.languageId).version === null) return;
    lastCursorNode = null;
    handleOpen(doc);
  }

  return {
    refresh,
    reveal,
    revealToText,
    revealFromCursor,
    handleActiveEditor,
    document,
    handleOpen,
    handleChange,
    handleClose,
    onDidSelect: (cb) => {
      selectCb = cb;
    },
    dispose: () => {
      tree.dispose();
    },
  };
}
