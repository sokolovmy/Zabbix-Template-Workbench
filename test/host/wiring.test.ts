import { describe, expect, it, beforeEach } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import * as fake from './fake-vscode';
import { activate } from '../../src/extension/extension';
import { buildModel } from '../../src/core/model/model';

const root = path.resolve(__dirname, '../..');
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));

const context = {
  subscriptions: [] as { dispose(): void }[],
  extensionUri: fake.Uri.file(root),
  extensionPath: root,
};

const yaml = `zabbix_export:
  version: '8.2'
  templates:
    - uuid: 0123456789ab4def8123456789abcdef
      template: T
      name: T
      groups:
        - name: Templates
      bogus: 1
`;

describe('проводка расширения (без Electron)', () => {
  beforeEach(() => {
    fake.calls.length = 0;
    fake.providers.length = 0;
    fake.handlers.clear();
    fake.diagnostics.clear();
    fake.documents.length = 0;
  });

  it('активируется при открытии yaml, xml и json', () => {
    const events: string[] = pkg.activationEvents ?? [];
    for (const lang of ['yaml', 'xml', 'json']) {
      expect(events, `нет onLanguage:${lang}`).toContain(`onLanguage:${lang}`);
    }
  });

  it('провайдеры зарегистрированы для yaml, xml и json', () => {
    activate(context as never);
    expect(fake.providers.length).toBeGreaterThan(0);
    for (const p of fake.providers) {
      const sel = JSON.stringify(p.selector);
      for (const lang of ['yaml', 'xml', 'json']) {
        expect(sel, `${p.kind}: нет ${lang}`).toContain(lang);
      }
    }
  });

  it('команды из package.json зарегистрированы', () => {
    activate(context as never);
    for (const c of pkg.contributes.commands ?? []) {
      expect(fake.handlers.has(`command:${c.command}`), c.command).toBe(true);
    }
  });

  for (const [lang, text] of [['yaml', yaml]] as const) {
    it(`диагностика ${lang}: ошибка не в позиции 0:0`, async () => {
      const doc = new fake.FakeDocument(lang, text);
      fake.documents.push(doc);
      activate(context as never);
      for (const h of fake.handlers.get('open') ?? []) await h(doc);
      await new Promise((r) => setTimeout(r, 400));
      const d = fake.diagnostics.get(doc.uri.toString()) as fake.Diagnostic[] | undefined;
      expect(d?.length, 'диагностик нет').toBeGreaterThan(0);
      const r = d![0].range;
      expect(r.start.line + r.start.character + r.end.line + r.end.character).toBeGreaterThan(0);
    });
  }
});

const FIX = path.join(root, 'test', 'fixtures', 'document');
const read = (file: string) => fs.readFileSync(path.join(FIX, file), 'utf8');

describe('X2b: провайдеры в xml и json', () => {
  beforeEach(() => {
    fake.calls.length = 0;
    fake.providers.length = 0;
    fake.handlers.clear();
    fake.diagnostics.clear();
    fake.documents.length = 0;
  });

  for (const [lang, file] of [
    ['xml', 'base.xml'],
    ['json', 'base.json'],
  ] as const) {
    it(`completion ${lang}: вставки формата`, () => {
      const text = read(file);
      const doc = new fake.FakeDocument(lang, text);
      fake.documents.push(doc);
      activate(context as never);
      const offset = lang === 'xml' ? text.lastIndexOf('</template>') : text.indexOf('"groups"');
      const provider = fake.handlers.get('completion')?.[0] as
        { provideCompletionItems(d: unknown, p: unknown): unknown[] } | undefined;
      expect(provider, 'completion provider').toBeDefined();
      const items = provider!.provideCompletionItems(doc, doc.positionAt(offset));
      expect(items.length, 'подсказок нет').toBeGreaterThan(0);
      const inserts = items.map((i) => String((i as { insertText?: unknown }).insertText));
      if (lang === 'xml') expect(inserts.some((s) => s.startsWith('<'))).toBe(true);
      else expect(inserts.some((s) => s.includes('"'))).toBe(true);
    });

    it(`hover ${lang}: метаданные поля`, () => {
      const text = read(file);
      const doc = new fake.FakeDocument(lang, text);
      fake.documents.push(doc);
      activate(context as never);
      const offset = lang === 'xml' ? text.indexOf('T</name>') + 1 : text.indexOf('"T"') + 1;
      const provider = fake.handlers.get('hover')?.[0] as
        { provideHover(d: unknown, p: unknown): unknown } | undefined;
      expect(provider, 'hover provider').toBeDefined();
      expect(provider!.provideHover(doc, doc.positionAt(offset)), 'hover нет').not.toBeNull();
    });
  }

  it('semantic tokens xml и json: вложенный код подсвечен', () => {
    for (const [lang, file] of [
      ['xml', 'nested-code.xml'],
      ['json', 'nested-code.json'],
    ] as const) {
      const text = read(file);
      const doc = new fake.FakeDocument(lang, text);
      fake.documents.push(doc);
      activate(context as never);
      const provider = fake.handlers.get('semanticTokens')?.[0] as
        { provideDocumentSemanticTokens(d: unknown): { data: number[] } | undefined } | undefined;
      expect(provider, 'semanticTokens provider').toBeDefined();
      const tokens = provider!.provideDocumentSemanticTokens(doc);
      expect(tokens?.data.length, `${lang}: токенов нет`).toBeGreaterThan(0);
    }
  });
});

describe('X2c: дерево, форма и применение в xml и json', () => {
  beforeEach(() => {
    fake.calls.length = 0;
    fake.providers.length = 0;
    fake.handlers.clear();
    fake.diagnostics.clear();
    fake.documents.length = 0;
    fake.webviews.length = 0;
    fake.appliedEdits.length = 0;
  });

  for (const [lang, file] of [
    ['xml', 'nested-code.xml'],
    ['json', 'nested-code.json'],
  ] as const) {
    it(`${lang}: выбор узла показывает свойства`, () => {
      const text = read(file);
      const doc = new fake.FakeDocument(lang, text);
      fake.documents.push(doc);
      activate(context as never);
      for (const h of fake.handlers.get('open') ?? []) h(doc);
      const model = buildModel(text, path.join(root, 'schemas'), lang);
      const item = [...model.nodes.values()].find((n) => n.kind === 'item');
      expect(item, 'айтем в модели').toBeDefined();
      for (const h of fake.handlers.get('treeSelection') ?? []) {
        h({ selection: [{ id: item!.id }] });
      }
      const view = fake.webviews[0];
      expect(view, 'webview не зарегистрирован').toBeDefined();
      const state = view.messages.find((m) => (m as { type?: string }).type === 'state') as
        { values?: Record<string, unknown> } | undefined;
      expect(state, 'сообщения state нет').toBeDefined();
      expect(Object.keys(state!.values ?? {}).length).toBeGreaterThan(0);
    });

    it(`${lang}: «Применить» вызывает applyEdit с правкой`, async () => {
      const text = read(file);
      const doc = new fake.FakeDocument(lang, text);
      fake.documents.push(doc);
      activate(context as never);
      for (const h of fake.handlers.get('open') ?? []) h(doc);
      const model = buildModel(text, path.join(root, 'schemas'), lang);
      const item = [...model.nodes.values()].find((n) => n.kind === 'item');
      expect(item).toBeDefined();
      for (const h of fake.handlers.get('treeSelection') ?? []) {
        h({ selection: [{ id: item!.id }] });
      }
      const view = fake.webviews[0];
      expect(view?.messageHandler, 'обработчик сообщений').toBeDefined();
      view!.messageHandler!({ type: 'edit', nodeId: item!.id, path: 'name', value: 'T2' });
      view!.messageHandler!({ type: 'apply' });
      await new Promise((r) => setTimeout(r, 50));
      expect(fake.appliedEdits.length, 'applyEdit не вызван').toBeGreaterThan(0);
      expect(fake.appliedEdits[0].ops.length).toBeGreaterThan(0);
    });
  }
});
