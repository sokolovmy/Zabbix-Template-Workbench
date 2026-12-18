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
`;

describe('клик по узлу-группе дерева', () => {
  beforeEach(() => {
    fake.handlers.clear();
    fake.documents.length = 0;
    fake.shown.length = 0;
  });

  it('показывает строку с ключом группы', async () => {
    const doc = new fake.FakeDocument('yaml', text);
    fake.documents.push(doc);
    activate({
      subscriptions: [],
      extensionUri: fake.Uri.file(process.cwd()),
      extensionPath: process.cwd(),
    } as never);
    for (const h of fake.handlers.get('open') ?? []) await h(doc);
    const templateId = '0123456789ab4def8123456789abcdef';
    const command = fake.handlers.get('command:zabbix-template-workbench.revealInEditor')?.[0];
    await command!(`${templateId}:items`);
    const call = fake.shown[fake.shown.length - 1];
    expect(call, 'showTextDocument не вызван').toBeDefined();
    expect(text.split('\n')[call.options.selection.start.line].trim()).toBe('items:');
  });
});
