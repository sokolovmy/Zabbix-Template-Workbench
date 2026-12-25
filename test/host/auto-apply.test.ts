import { describe, expect, it } from 'vitest';
import * as fake from './fake-vscode';
import { activate } from '../../src/extension/extension';

const source = `zabbix_export:
  version: '5.0'
  templates:
    - template: T
      name: T
      items:
        - name: a
          key: a
`;

const wait = () => new Promise((r) => setTimeout(r, 50));

async function start() {
  fake.handlers.clear();
  fake.documents.length = 0;
  fake.webviews.length = 0;
  const doc = new fake.FakeDocument('yaml', source);
  fake.documents.push(doc);
  activate({
    subscriptions: [],
    extensionUri: fake.Uri.file(process.cwd()),
    extensionPath: process.cwd(),
  } as never);
  for (const h of fake.handlers.get('open') ?? []) await h(doc);
  const view = fake.webviews.at(-1)!;
  const offset = source.indexOf('key: a');
  for (const h of fake.handlers.get('selection') ?? []) {
    await h({ textEditor: { document: doc }, selections: [{ active: doc.positionAt(offset) }] });
  }
  await wait();
  const state = (): any => view.messages.filter((m: any) => m.type === 'state').at(-1);
  const edit = async (nodeId: string, path: string, value: unknown) => {
    await view.messageHandler!({ type: 'edit', nodeId, path, value });
    await wait();
  };
  return { doc, state, edit };
}

describe('автоприменение', () => {
  it('пишет в документ и находит переименованный узел без uuid', async () => {
    const h = await start();
    const old = h.state().nodeId as string;
    await h.edit(old, 'name', 'b');
    expect(h.doc.getText()).toContain('- name: b');
    expect(h.state().nodeId).not.toBe(old);
    await h.edit(old, 'key', 'k2'); // правка, отправленная со старым ID
    expect(h.doc.getText()).toContain('key: k2');
  });

  it('пустая строка таблицы остаётся в форме', async () => {
    const h = await start();
    await h.edit(h.state().nodeId, 'tags', [{ tag: '' }]);
    expect(h.state().values.tags).toEqual([{ tag: '' }]);
  });
});
