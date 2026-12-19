import { beforeEach, describe, expect, it } from 'vitest';
import * as fake from './fake-vscode';
import { activate } from '../../src/extension/extension';

const TRIGGER_ID = '2123456789ab4def8123456789abcdef';

const xml = `<?xml version="1.0" encoding="UTF-8"?>
<zabbix_export>
    <version>8.2</version>
    <template_groups>
        <template_group>
            <uuid>7df96b18c230490a9a0a9e2307226338</uuid>
            <name>Templates</name>
        </template_group>
    </template_groups>
    <templates>
        <template>
            <uuid>0123456789ab4def8123456789abcdef</uuid>
            <template>T</template>
            <name>T</name>
            <items>
                <item>
                    <uuid>1123456789ab4def8123456789abcdef</uuid>
                    <name>Item one</name>
                    <key>item.one</key>
                    <triggers>
                        <trigger>
                            <uuid>${TRIGGER_ID}</uuid>
                            <expression>last(/T/item.one)=0</expression>
                            <name>Trigger one</name>
                            <priority>INFO</priority>
                        </trigger>
                    </triggers>
                </item>
            </items>
        </template>
    </templates>
</zabbix_export>
`;

const json = JSON.stringify(
  {
    zabbix_export: {
      version: '8.2',
      template_groups: [{ uuid: '7df96b18c230490a9a0a9e2307226338', name: 'Templates' }],
      templates: [
        {
          uuid: '0123456789ab4def8123456789abcdef',
          template: 'T',
          name: 'T',
          items: [
            {
              uuid: '1123456789ab4def8123456789abcdef',
              name: 'Item one',
              key: 'item.one',
              triggers: [
                {
                  uuid: TRIGGER_ID,
                  expression: 'last(/T/item.one)=0',
                  name: 'Trigger one',
                  priority: 'INFO',
                },
              ],
            },
          ],
        },
      ],
    },
  },
  null,
  4,
);

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

describe('синхронизация дерева и текста в XML и JSON (без Electron)', () => {
  beforeEach(() => {
    fake.handlers.clear();
    fake.documents.length = 0;
    fake.treeReveals.length = 0;
    fake.shown.length = 0;
  });

  for (const [lang, text, nameLine] of [
    ['xml', xml, '<name>Trigger one</name>'],
    ['json', json, '"name": "Trigger one",'],
  ] as const) {
    it(`${lang}: курсор выделяет узел в дереве, клик показывает строку с именем`, async () => {
      const doc = new fake.FakeDocument(lang, text);
      fake.documents.push(doc);
      activate({
        subscriptions: [],
        extensionUri: fake.Uri.file(process.cwd()),
        extensionPath: process.cwd(),
      } as never);
      for (const h of fake.handlers.get('open') ?? []) await h(doc);

      const offset = text.indexOf('INFO') + 1;
      for (const h of fake.handlers.get('selection') ?? []) {
        await h({
          textEditor: { document: doc },
          selections: [{ active: doc.positionAt(offset) }],
        });
      }
      await wait(300);
      const revealed = fake.treeReveals[fake.treeReveals.length - 1];
      expect(revealed?.element.id, 'tree.reveal не вызван').toBe(TRIGGER_ID);

      const command = fake.handlers.get('command:zabbix-template-workbench.revealInEditor')?.[0];
      await command!(TRIGGER_ID);
      const call = fake.shown[fake.shown.length - 1];
      expect(text.split('\n')[call.options.selection.start.line].trim()).toBe(nameLine);
    });
  }
});
