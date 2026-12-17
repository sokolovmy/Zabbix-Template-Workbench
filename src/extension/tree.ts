/**
 * TreeView дерева объектов (T1): представление модели (контракт T1) в панели
 * VS Code. Раскрытие и выделение сохраняются после правок (ID стабильны),
 * поиск по имени, значки ошибок, переход к тексту и обратно.
 */
import * as path from 'node:path';
import {
  EventEmitter,
  Range,
  Selection,
  TextEditorRevealType,
  ThemeIcon,
  TreeItem,
  TreeItemCollapsibleState,
} from 'vscode';
import type * as vscodeNs from 'vscode';
import type { ModelNode, TemplateModel } from '../../docs/contracts/model';
import { buildModel, attachDiagnostics } from '../core/model/model';
import { validateDocumentCore } from './diagnostics';
import { parseDocument, formatForLanguage } from '../core/document';

/** Иконки по типу узла (Codicon-имена). */
const KIND_ICON: Record<string, string> = {
  'templates-root': 'folder-library',
  'valuemaps-root': 'symbol-namespace',
  'template': 'symbol-object',
  'items': 'symbol-misc',
  'item': 'symbol-property',
  'triggers': 'symbol-event',
  'trigger': 'symbol-event',
  'lld': 'symbol-misc',
  'item-prototypes': 'symbol-misc',
  'item-prototype': 'symbol-property',
  'trigger-prototypes': 'symbol-event',
  'trigger-prototype': 'symbol-event',
  'host-prototypes': 'symbol-object',
  'host-prototype': 'symbol-object',
  'discovery-prototypes': 'symbol-misc',
  'discovery-prototype': 'symbol-misc',
  'valuemap': 'symbol-namespace',
};

export interface TreeProvider {
  refresh: () => void;
  /** Раскрыть узел в дереве (с предками) и выделить. */
  reveal: (id: string) => Promise<void>;
  /** Перейти к тексту узла в редакторе (выделить диапазон). */
  revealToText: (id: string) => void;
  handleOpen: (doc: vscodeNs.TextDocument) => void;
  handleChange: (doc: vscodeNs.TextDocument) => void;
  handleClose: (doc: vscodeNs.TextDocument) => void;
  /** Регистрация колбэка выделения узла (F2: курсор выделяет узел → форма). */
  onDidSelect: (cb: (nodeId: string | null) => void) => void;
  dispose: () => void;
}

export function createTreeProvider(
  vscode: typeof import('vscode'),
  extensionPath: string,
): TreeProvider {
  const schemasDir = path.join(extensionPath, 'schemas');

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
    );
    item.tooltip = node.diagnostics.length > 0 ? node.diagnostics.join(', ') : node.kind;
    // узлы-секции (range null) – отдельный contextValue: «Удалить объект»
    // (F4) показывается только на реальных объектах (у секции «LLD» тот же
    // kind, что и у правила LLD)
    item.contextValue = node.range === null ? `${node.kind}-section` : node.kind;
    if (node.range) {
      item.command = {
        command: 'zabbix-template-workbench.revealInEditor',
        title: 'Перейти к тексту',
        arguments: [node.id],
      };
    }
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
    const start = activeDoc.positionAt(node.range.start);
    const end = activeDoc.positionAt(node.range.end);
    const range = new Range(start, end);
    const editor = vscode.window.activeTextEditor;
    if (editor && editor.document === activeDoc) {
      editor.selection = new Selection(range.start, range.end);
      editor.revealRange(range, TextEditorRevealType.InCenterIfOutsideViewport);
    }
  }

  return {
    refresh,
    reveal,
    revealToText,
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
