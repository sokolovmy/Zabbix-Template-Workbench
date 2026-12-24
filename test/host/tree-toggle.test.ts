import { describe, expect, it } from 'vitest';
import * as vscode from './fake-vscode';
import { createTreeProvider } from '../../src/extension/tree';
import { TEMPLATE } from './template-3formats';

describe('клик по ветке дерева', () => {
  it('у веток нет команды (клик раскрывает), у листьев есть', () => {
    vscode.handlers.clear();
    const doc = new vscode.FakeDocument('yaml', TEMPLATE.yaml);
    let provider: any;
    const create = (_id: string, options: any) => {
      provider = options.treeDataProvider;
      return (vscode.window.createTreeView as () => unknown)();
    };
    const tree = createTreeProvider(
      { ...vscode, window: { ...vscode.window, createTreeView: create } } as never,
      process.cwd(),
    );
    tree.handleOpen(doc as never);
    const walk = (nodes: any[]): any[] => nodes.flatMap((n) => [n, ...walk(provider.getChildren(n))]);
    for (const node of walk(provider.getChildren())) {
      if (node.children.length > 0) {
        expect(provider.getTreeItem(node).command, node.label).toBeUndefined();
      } else if (node.range) {
        expect(provider.getTreeItem(node).command, node.label).toBeDefined();
      }
    }
  });
});
