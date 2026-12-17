import { describe, expect, it, beforeEach } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import * as fake from './fake-vscode';
import { activate } from '../../src/extension/extension';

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
