import { beforeEach, describe, expect, it } from 'vitest';
import * as fake from './fake-vscode';
import { activate } from '../../src/extension/extension';

const text = `zabbix_export:
  version: '8.2'
  template_groups:
    - uuid: 7df96b18c230490a9a0a9e2307226338
      name: Templates
  templates:
    - uuid: 0123456789ab4def8123456789abcdef
      template: T
      name: T
      groups:
        - name: Templates
      items:
        - uuid: 1123456789ab4def8123456789abcdef
          name: Item one
          key: item.one
          triggers:
            - uuid: 2123456789ab4def8123456789abcdef
              expression: 'last(/T/item.one)=0'
              name: Trigger one
              priority: INFO
`;

const TRIGGER_ID = '2123456789ab4def8123456789abcdef';
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function open(): Promise<fake.FakeDocument> {
  const doc = new fake.FakeDocument('yaml', text);
  fake.documents.push(doc);
  activate({
    subscriptions: [],
    extensionUri: fake.Uri.file(process.cwd()),
    extensionPath: process.cwd(),
  } as never);
  for (const h of fake.handlers.get('open') ?? []) await h(doc);
  return doc;
}

describe('синхронизация дерева и текста (без Electron)', () => {
  beforeEach(() => {
    fake.calls.length = 0;
    fake.handlers.clear();
    fake.documents.length = 0;
    fake.treeReveals.length = 0;
    fake.shown.length = 0;
  });

  it('курсор в тексте выделяет узел в дереве, не забирая фокус', async () => {
    const doc = await open();
    const offset = text.indexOf('priority: INFO') + 3;
    for (const h of fake.handlers.get('selection') ?? []) {
      await h({
        textEditor: { document: doc },
        selections: [{ active: doc.positionAt(offset) }],
      });
    }
    await wait(300);
    const last = fake.treeReveals[fake.treeReveals.length - 1];
    expect(last, 'tree.reveal не вызван').toBeDefined();
    expect(last.element.id).toBe(TRIGGER_ID);
    expect(last.options).toMatchObject({ select: true, focus: false });
  });

  it('клик по узлу показывает строку с именем объекта', async () => {
    const doc = await open();
    const command = fake.handlers.get('command:zabbix-template-workbench.revealInEditor')?.[0];
    expect(command, 'команда не зарегистрирована').toBeDefined();
    await command!(TRIGGER_ID);
    const call = fake.shown[fake.shown.length - 1];
    expect(call, 'showTextDocument не вызван').toBeDefined();
    expect(call.doc).toBe(doc);
    const line = call.options.selection.start.line;
    expect(text.split('\n')[line]).toContain('name: Trigger one');
    expect(call.options.preserveFocus).toBe(true);
  });
});
