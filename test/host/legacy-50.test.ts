import { describe, expect, it } from 'vitest';
import * as fake from './fake-vscode';
import { activate } from '../../src/extension/extension';

const yaml = `zabbix_export:
  version: '5.0'
  templates:
    - template: T
      name: T
      applications:
        - name: CPU
      items:
        - name: a
          key: a
          applications:
            - name: CPU
          valuemap:
            name: State
  value_maps:
    - name: State
      mappings:
        - value: '1'
          newvalue: Up
`;

const xml = `<?xml version="1.0" encoding="UTF-8"?>
<zabbix_export>
    <version>5.0</version>
    <templates>
        <template>
            <template>T</template>
            <name>T</name>
            <items>
                <item>
                    <name>a</name>
                    <key>a</key>
                </item>
            </items>
        </template>
    </templates>
</zabbix_export>
`;

const wait = () => new Promise((r) => setTimeout(r, 50));

async function start(language = 'yaml', source = yaml) {
  fake.handlers.clear();
  fake.documents.length = 0;
  fake.webviews.length = 0;
  const doc = new fake.FakeDocument(language, source);
  fake.documents.push(doc);
  activate({
    subscriptions: [],
    extensionUri: fake.Uri.file(process.cwd()),
    extensionPath: process.cwd(),
  } as never);
  for (const h of fake.handlers.get('open') ?? []) await h(doc);
  const view = fake.webviews.at(-1)!;
  const select = async (needle: string) => {
    for (const h of fake.handlers.get('selection') ?? []) {
      const active = doc.positionAt(doc.getText().indexOf(needle));
      await h({ textEditor: { document: doc }, selections: [{ active }] });
    }
    await wait();
  };
  const state = (): any => view.messages.filter((m: any) => m.type === 'state').at(-1);
  const edit = async (path: string, value: unknown) => {
    await view.messageHandler!({ type: 'edit', nodeId: state().nodeId, path, value });
    await wait();
  };
  return { doc, select, state, edit };
}

describe('Zabbix 5.0', () => {
  it('value maps шаблона – это глобальные value_maps, переименование правит ссылки', async () => {
    const h = await start();
    await h.select('template: T');
    const maps = h.state().values.valuemaps;
    expect(maps).toHaveLength(1);
    await h.edit('valuemaps', [{ ...maps[0], name: 'Status' }]);
    const text = h.doc.getText();
    expect(text).not.toContain('State');
    expect(text.match(/name: Status/g)).toHaveLength(2);
    expect(text).not.toContain('valuemaps:');
    await h.edit('valuemaps', [...h.state().values.valuemaps, { name: 'New', mappings: [] }]);
    expect(h.doc.getText()).toContain('- name: New');
    expect(h.state().values.valuemaps).toHaveLength(2);
  });

  it('applications: переименование в шаблоне и новое имя из элемента', async () => {
    const h = await start();
    await h.select('template: T');
    await h.edit('applications', [{ name: 'Processor' }]);
    expect(h.doc.getText()).not.toContain('CPU');
    expect(h.doc.getText().match(/name: Processor/g)).toHaveLength(2);
    await h.select('key: a');
    await h.edit('applications', [{ name: 'Processor' }, { name: 'Disk' }]);
    expect(h.doc.getText().match(/name: Disk/g)).toHaveLength(2);
  });

  it('XML: первый value map и приложение создаются с нуля', async () => {
    const h = await start('xml', xml);
    await h.select('<template>T');
    await h.edit('valuemaps', [{ name: 'S', mappings: [{ value: '1', newvalue: 'Up' }] }]);
    await h.edit('applications', [{ name: 'CPU' }]);
    const text = h.doc.getText();
    expect(text).toContain('<value_maps>');
    expect(text).toContain('<value_map>');
    expect(text).toContain('<mapping>');
    expect(text).toContain('<application>');
    expect(text).not.toContain('<valuemaps>');
  });
});
