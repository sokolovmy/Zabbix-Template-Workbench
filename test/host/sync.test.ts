import { beforeEach, describe, expect, it } from 'vitest';
import * as fake from './fake-vscode';
import { activate } from '../../src/extension/extension';
import { FORMATS, TEMPLATE, TRIGGER_ID, type Format } from './template-3formats';

/**
 * Карточка Y6: поиск узла по курсору и переход к тексту для yaml, xml и json –
 * один шаблон в трёх записях.
 */

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Строка с именем триггера в формате (проверка перехода к тексту). */
const NAME_LINE: Record<Format, string> = {
  yaml: 'name: Trigger one',
  xml: '<name>Trigger one</name>',
  json: '"name": "Trigger one"',
};

async function open(format: Format): Promise<fake.FakeDocument> {
  const doc = new fake.FakeDocument(format, TEMPLATE[format]);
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

  for (const format of FORMATS) {
    it(`${format}: курсор в тексте выделяет узел в дереве, не забирая фокус`, async () => {
      const doc = await open(format);
      const offset = TEMPLATE[format].indexOf('INFO') + 1;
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

    it(`${format}: клик по узлу показывает строку с именем объекта`, async () => {
      const doc = await open(format);
      const command = fake.handlers.get('command:zabbix-template-workbench.revealInEditor')?.[0];
      expect(command, 'команда не зарегистрирована').toBeDefined();
      await command!(TRIGGER_ID);
      const call = fake.shown[fake.shown.length - 1];
      expect(call, 'showTextDocument не вызван').toBeDefined();
      expect(call.doc).toBe(doc);
      const line = call.options.selection.start.line;
      expect(TEMPLATE[format].split('\n')[line]).toContain(NAME_LINE[format]);
      expect(call.options.preserveFocus).toBe(true);
    });
  }
});
