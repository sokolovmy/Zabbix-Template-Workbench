import { describe, expect, it } from 'vitest';
import * as fake from './fake-vscode';
import { activate } from '../../src/extension/extension';

const xmlHead = `<?xml version="1.0" encoding="UTF-8"?>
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
            <groups>
                <group>
                    <name>Templates</name>
                </group>
            </groups>
            <items>
                <item>
                    <uuid>1123456789ab4def8123456789abcdef</uuid>
                    <name>Item one</name>
                    <key>item.one</key>
                    <triggers>
                        <trigger>
                            <uuid>2123456789ab4def8123456789abcdef</uuid>
                            <expression>last(/T/item.one)=0</expression>
                            <name>Trigger one</name>
`;

const jsonHead = `{
    "zabbix_export": {
        "version": "8.2",
        "template_groups": [{"uuid": "7df96b18c230490a9a0a9e2307226338", "name": "Templates"}],
        "templates": [
            {
                "uuid": "0123456789ab4def8123456789abcdef",
                "template": "T",
                "name": "T",
                "groups": [{"name": "Templates"}],
                "items": [
                    {
                        "uuid": "1123456789ab4def8123456789abcdef",
                        "name": "Item one",
                        "key": "item.one",
                        "triggers": [
                            {
                                "uuid": "2123456789ab4def8123456789abcdef",
                                "expression": "last(/T/item.one)=0",
                                "name": "Trigger one",
`;

async function complete(lang: string, text: string): Promise<string[]> {
  activate({
    subscriptions: [],
    extensionUri: fake.Uri.file(process.cwd()),
    extensionPath: process.cwd(),
  } as never);
  const provider = fake.handlers.get('completion')?.[0] as unknown as {
    provideCompletionItems: (d: unknown, p: unknown) => Promise<unknown>;
  };
  // Маркер `|` задаёт позицию курсора; без него курсор в конце текста.
  const marker = text.indexOf('|');
  const offset = marker === -1 ? text.length : marker;
  const doc = new fake.FakeDocument(lang, marker === -1 ? text : text.replace('|', ''));
  const res = (await provider.provideCompletionItems(doc, doc.positionAt(offset))) as
    { label: unknown }[] | { items: { label: unknown }[] } | undefined;
  const items = Array.isArray(res) ? res : (res?.items ?? []);
  return items.map((i) => String(i.label));
}

describe('дополнение во вложенных объектах XML и JSON (без Electron)', () => {
  const cases: Array<[string, string, string, string[]]> = [
    [
      'xml: новая строка после последнего тега',
      'xml',
      `${xmlHead}                            `,
      ['priority', 'recovery_expression'],
    ],
    ['xml: набор «<pri»', 'xml', `${xmlHead}                            <pri`, ['priority']],
    [
      'xml: внутри <priority>',
      'xml',
      `${xmlHead}                            <priority>|</priority>\n`,
      ['INFO', 'WARNING', 'DISASTER'],
    ],
    [
      'json: новая строка после запятой',
      'json',
      `${jsonHead}                                `,
      ['priority', 'recovery_expression'],
    ],
    ['json: набор «"pri»', 'json', `${jsonHead}                                "pri`, ['priority']],
    [
      'json: значение priority',
      'json',
      `${jsonHead}                                "priority": "`,
      ['INFO', 'WARNING', 'DISASTER'],
    ],
  ];
  for (const [name, lang, text, expected] of cases) {
    it(name, async () => {
      const labels = await complete(lang, text);
      expect(labels).toEqual(expect.arrayContaining(expected));
    });
  }
});
