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
  const open = async () => {
    await view.messageHandler!({ type: 'open-valuemaps' });
    await wait();
  };
  return { doc, select, state, edit, open };
}

describe('Zabbix 5.0', () => {
  it('ветка Value maps: добавление и переименование правит ссылки', async () => {
    const h = await start();
    await h.select('template: T');
    const tabs = h.state().layout.tabs.map((t: any) => t.id);
    expect(tabs).not.toContain('valuemap-tab');
    await h.select('name: State\n      mappings');
    expect(h.state().kind).toBe('valuemap');
    await h.edit('name', 'Status');
    const text = h.doc.getText();
    expect(text).not.toContain('State');
    expect(text.match(/name: Status/g)).toHaveLength(2);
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
    await h.select('<key>a');
    await h.open();
    expect(h.state().kind).toBe('valuemaps');
    await h.edit('valuemaps', [{ name: 'S', mappings: [{ value: '1', newvalue: 'Up' }] }]);
    await h.select('<template>T');
    await h.edit('applications', [{ name: 'CPU' }]);
    const text = h.doc.getText();
    expect(text).toContain('<value_maps>');
    expect(text).toContain('<value_map>');
    expect(text).toContain('<mapping>');
    expect(text).toContain('<application>');
    expect(text).not.toContain('<valuemaps>');
  });

  it('переход по клику на ветку не закрывает её форму', async () => {
    const h = await start();
    await h.open();
    await h.select('value_maps:');
    expect(h.state().kind).toBe('valuemaps');
    await h.edit('valuemaps', [...h.state().values.valuemaps, { name: 'New' }]);
    expect(h.doc.getText()).toContain('- name: New');
    expect(h.state().values.valuemaps).toHaveLength(2);
  });

  it('препроцессинг 5.0: JS виден, новый шаг пишется в params', async () => {
    const source = yaml.replace(
      '          key: a\n',
      '          key: a\n          preprocessing:\n            - type: JAVASCRIPT\n              params: return value;\n',
    );
    for (const [language, text] of [
      ['yaml', source],
      [
        'xml',
        xml.replace(
          '<key>a</key>',
          '<key>a</key><preprocessing><step><type>JAVASCRIPT</type><params>return value;</params></step></preprocessing>',
        ),
      ],
    ] as const) {
      const h = await start(language, text);
      await h.select(language === 'yaml' ? 'key: a' : '<key>a');
      const steps = h.state().values.preprocessing;
      expect(steps[0].parameters).toEqual(['return value;']);
      await h.edit('preprocessing', [...steps, { type: 'REGEX', parameters: ['a(.)', '\\1'] }]);
      const out = h.doc.getText();
      expect(out).toContain('REGEX');
      expect(out).toContain('return value;');
      expect(out).not.toMatch(/parameter/);
      expect(h.state().values.preprocessing[1].parameters).toEqual(['a(.)', '\\1']);
    }
  });

  it('пустая ветка Value maps остаётся, удаление идёт по документу дерева', async () => {
    const h = await start();
    const run = async (id: string) => {
      await (fake.handlers.get('command:zabbix-template-workbench.delete')![0] as any)({ id });
      await wait();
    };
    // Набор текста: на миг документ невалиден.
    const good = h.doc.getText();
    for (const text of ['{', good]) {
      (h.doc as any).text = text;
      for (const fn of fake.handlers.get('change') ?? []) await fn({ document: h.doc });
    }
    await h.select('name: State\n      mappings');
    const ask = fake.window.showWarningMessage;
    fake.window.showWarningMessage = (async () => 'Delete') as typeof ask;
    await run(h.state().nodeId);
    fake.window.showWarningMessage = ask;
    expect(h.doc.getText()).not.toContain('newvalue');
    await h.open();
    await h.edit('valuemaps', [{ name: 'Again' }]);
    expect(h.doc.getText()).toContain('- name: Again');
  });
});
