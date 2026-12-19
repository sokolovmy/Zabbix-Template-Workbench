import { describe, expect, it } from 'vitest';
import * as fake from './fake-vscode';
import { activate } from '../../src/extension/extension';
import { FORMATS, TEMPLATE, type Format } from './template-3formats';

/**
 * Карточка Y6: дополнение во вложенных объектах и после последнего ключа для
 * yaml, xml и json – один шаблон в трёх записях. Маркер `|` – позиция
 * курсора; из текста он убирается.
 */

/** Вставка `insert` после первого вхождения `anchor`. */
function insertAfter(format: Format, anchor: string, insert: string): string {
  const text = TEMPLATE[format];
  const idx = text.indexOf(anchor);
  if (idx < 0) throw new Error(`якорь не найден (${format}): ${anchor}`);
  return text.slice(0, idx + anchor.length) + insert + text.slice(idx + anchor.length);
}

/** Замена `anchor` на `replacement` (маркер `|` внутри). */
function replaceWith(format: Format, anchor: string, replacement: string): string {
  const text = TEMPLATE[format];
  const idx = text.indexOf(anchor);
  if (idx < 0) throw new Error(`якорь не найден (${format}): ${anchor}`);
  return text.slice(0, idx) + replacement + text.slice(idx + anchor.length);
}

async function complete(lang: string, text: string): Promise<string[]> {
  activate({
    subscriptions: [],
    extensionUri: fake.Uri.file(process.cwd()),
    extensionPath: process.cwd(),
  } as never);
  const provider = fake.handlers.get('completion')?.[0] as unknown as {
    provideCompletionItems: (d: unknown, p: unknown) => Promise<unknown>;
  };
  const marker = text.indexOf('|');
  const offset = marker === -1 ? text.length : marker;
  const doc = new fake.FakeDocument(lang, marker === -1 ? text : text.replace('|', ''));
  const res = (await provider.provideCompletionItems(doc, doc.positionAt(offset))) as
    { label: unknown }[] | { items: { label: unknown }[] } | undefined;
  const items = Array.isArray(res) ? res : (res?.items ?? []);
  return items.map((i) => String(i.label));
}

/** Курсор на новой строке после последнего ключа триггера (отступ триггера). */
function afterTriggerLastKey(format: Format): string {
  switch (format) {
    case 'yaml':
      return insertAfter(format, 'priority: INFO\n', ' '.repeat(14) + '|');
    case 'xml':
      return insertAfter(format, '<priority>INFO</priority>\n', ' '.repeat(28) + '|');
    case 'json':
      return insertAfter(format, '"priority": "INFO"\n', ' '.repeat(32) + '|');
  }
}

describe('дополнение во вложенных объектах (без Electron)', () => {
  for (const format of FORMATS) {
    it(`${format}: ключи триггера внутри айтема (после последнего ключа)`, async () => {
      const labels = await complete(format, afterTriggerLastKey(format));
      expect(labels).toContain('priority');
      expect(labels).toContain('recovery_expression');
    });

    it(`${format}: значения константы priority`, async () => {
      const text =
        format === 'yaml'
          ? replaceWith(format, 'priority: INFO', 'priority: |INFO')
          : format === 'xml'
            ? replaceWith(format, '<priority>INFO</priority>', '<priority>|INFO</priority>')
            : replaceWith(format, '"priority": "INFO"', '"priority": "|INFO"');
      const labels = await complete(format, text);
      expect(labels).toEqual(expect.arrayContaining(['INFO', 'WARNING', 'DISASTER']));
    });

    it(`${format}: ключи айтема (внутри объекта, после key)`, async () => {
      const text =
        format === 'yaml'
          ? insertAfter(format, 'key: item.one\n', ' '.repeat(10) + '|\n')
          : format === 'xml'
            ? insertAfter(format, '<key>item.one</key>\n', ' '.repeat(20) + '|\n')
            : insertAfter(format, '"key": "item.one",\n', ' '.repeat(24) + '|\n');
      const labels = await complete(format, text);
      expect(labels).toContain('value_type');
    });
  }

  // Недописанный тег/ключ: контекст ищется в «починенной» копии (X2b).
  it('xml: набор «<pri» после последнего тега', async () => {
    const head = TEMPLATE.xml.slice(0, TEMPLATE.xml.indexOf('</trigger>'));
    const labels = await complete('xml', head + '<pri');
    expect(labels).toContain('priority');
  });

  it('json: набор «"pri» после последней записи', async () => {
    const head = TEMPLATE.json.slice(0, TEMPLATE.json.indexOf('"priority"'));
    const labels = await complete('json', head + '"pri');
    expect(labels).toContain('priority');
  });
});
