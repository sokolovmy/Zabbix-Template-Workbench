import { describe, expect, it } from 'vitest';
import * as fake from './fake-vscode';
import { activate } from '../../src/extension/extension';

const head = `zabbix_export:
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
          name: Item
          key: item.key
          triggers:
            - uuid: 2123456789ab4def8123456789abcdef
              expression: 'last(/T/item.key)=0'
              name: Trigger
`;

async function complete(text: string): Promise<string[]> {
  activate({
    subscriptions: [],
    extensionUri: fake.Uri.file(process.cwd()),
    extensionPath: process.cwd(),
  } as never);
  const provider = fake.handlers.get('completion')?.[0] as unknown as {
    provideCompletionItems: (d: unknown, p: unknown) => Promise<unknown>;
  };
  const doc = new fake.FakeDocument('yaml', text);
  const res = (await provider.provideCompletionItems(doc, doc.positionAt(text.length))) as
    { label: unknown }[] | { items: { label: unknown }[] } | undefined;
  const items = Array.isArray(res) ? res : (res?.items ?? []);
  return items.map((i) => String(i.label));
}

describe('дополнение во вложенных объектах (без Electron)', () => {
  it('ключи триггера внутри айтема', async () => {
    const labels = await complete(`${head}              `);
    expect(labels).toContain('priority');
    expect(labels).toContain('recovery_expression');
  });

  it('значения константы priority', async () => {
    const labels = await complete(`${head}              priority: `);
    expect(labels).toEqual(expect.arrayContaining(['INFO', 'WARNING', 'DISASTER']));
  });

  it('ключи айтема', async () => {
    const labels = await complete(`${head.split('          triggers:')[0]}          `);
    expect(labels).toContain('value_type');
  });
});
