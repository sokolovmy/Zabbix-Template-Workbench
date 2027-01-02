import * as assert from 'assert';
import { describe, it } from './runner';
import * as vscode from 'vscode';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

/**
 * Карточка Y7: проверки через настоящий API VS Code на шаблонах в трёх
 * форматах из `test/fixtures/document` – файлы создаются на диске (временный
 * каталог). Дерево и webview из тестов расширения не видны (ограничение
 * карточки): проверяются активация при открытии, диагностики с позицией не
 * 0:0, дополнение (ключи триггера и константы priority) и revealInEditor.
 *
 * Файл идёт в suite первым: проверка активации при открытии должна выполниться
 * до явной `activate()` в extension.test.js.
 */

const EXTENSION_ID = 'holse.zabbix-template-workbench';
/** UUID триггера фикстуры trigger.* – ID узла модели для revealInEditor. */
const TRIGGER_UUID = '2123456789ab4def8123456789abcdef';

type Format = 'yaml' | 'xml' | 'json';
const FORMATS: readonly Format[] = ['yaml', 'xml', 'json'];
const EXT: Record<Format, string> = { yaml: '.yaml', xml: '.xml', json: '.json' };

const FIXTURES = path.resolve(__dirname, '..', '..', '..', 'test', 'fixtures', 'document');

/** Строка с именем триггера в формате (проверка revealInEditor). */
const NAME_LINE: Record<Format, string> = {
  yaml: 'name: Trigger one',
  xml: '<name>Trigger one</name>',
  json: '"name": "Trigger one"',
};

/** Последний ключ триггера и его отступ (дополнение ключей внутри объекта). */
const TRIGGER_LAST_KEY: Record<Format, [string, number]> = {
  yaml: ['priority: INFO\n', 14],
  xml: ['<priority>INFO</priority>\n', 28],
  json: ['"priority": "INFO"\n', 32],
};

/** Маркер значения priority: курсор ставится сразу за ним (дополнение констант). */
const PRIORITY_VALUE: Record<Format, string> = {
  yaml: 'priority: ',
  xml: '<priority>',
  json: '"priority": "',
};

function fixtureText(name: string, format: Format): string {
  return fs.readFileSync(path.join(FIXTURES, `${name}${EXT[format]}`), 'utf8');
}

/** Файл на диске (временный каталог) + открытый в редакторе документ. */
async function openOnDisk(text: string, format: Format): Promise<vscode.TextDocument> {
  const file = path.join(
    os.tmpdir(),
    `zabbix-y7-${Date.now()}-${Math.random().toString(36).slice(2)}${EXT[format]}`,
  );
  fs.writeFileSync(file, text);
  const doc = await vscode.workspace.openTextDocument(vscode.Uri.file(file));
  await vscode.window.showTextDocument(doc);
  return doc;
}

async function waitUntil(
  check: () => boolean | Promise<boolean>,
  timeoutMs: number,
): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    if (await check()) return;
    if (Date.now() >= deadline) throw new Error(`waitUntil: timeout ${timeoutMs}ms`);
    await new Promise((r) => setTimeout(r, 100));
  }
}

/** Опрос getDiagnostics: состояние может уже соответствовать до первого события. */
async function waitForDiagnostics(
  uri: vscode.Uri,
  predicate: (diags: readonly vscode.Diagnostic[]) => boolean,
  timeoutMs = 8000,
): Promise<readonly vscode.Diagnostic[]> {
  const deadline = Date.now() + timeoutMs;
  let current: readonly vscode.Diagnostic[] = [];
  for (;;) {
    current = vscode.languages.getDiagnostics(uri);
    if (predicate(current)) return current;
    if (Date.now() >= deadline) {
      throw new Error(
        `Timed out after ${timeoutMs}ms waiting for diagnostics. Current: ${JSON.stringify(
          current.map((d) => d.message),
        )}`,
      );
    }
    await new Promise((r) => setTimeout(r, 100));
  }
}

async function completeLabels(
  doc: vscode.TextDocument,
  position: vscode.Position,
): Promise<string[]> {
  const result = await vscode.commands.executeCommand<
    vscode.CompletionList | vscode.CompletionItem[]
  >('vscode.executeCompletionItemProvider', doc.uri, position);
  const items = Array.isArray(result) ? result : (result?.items ?? []);
  // Провайдер расширения всегда ставит строковый label; CompletionItemLabel –
  // на случай сторонних провайдеров.
  return items.map((i) => (typeof i.label === 'string' ? i.label : i.label.label));
}

describe('Y7: настоящий API VS Code', () => {
  describe('активация при открытии файла (панель Zabbix не открывалась)', () => {
    // Предусловие: до первого открытия файла расширение неактивно – иначе
    // проверка «активация при открытии» ниже ничего не доказывает.
    it('расширение неактивно до открытия файла', () => {
      const extension = vscode.extensions.getExtension(EXTENSION_ID);
      assert.ok(extension, 'расширение не найдено');
      assert.strictEqual(
        extension.isActive,
        false,
        'расширение должно быть неактивно до первого открытия файла',
      );
    });
    for (const format of FORMATS) {
      it(`${format}: расширение активно после открытия файла`, async function () {
        this.timeout(15000);
        const extension = vscode.extensions.getExtension(EXTENSION_ID);
        assert.ok(extension, 'расширение не найдено');
        const doc = await openOnDisk(fixtureText('base', format), format);
        await waitUntil(() => extension.isActive === true, 5000);
        assert.strictEqual(extension.isActive, true);
        const editor = vscode.window.activeTextEditor;
        assert.ok(editor, 'активного редактора нет');
        assert.strictEqual(editor.document.uri.toString(), doc.uri.toString());
      });
    }
  });

  describe('диагностики через vscode.languages.getDiagnostics', () => {
    for (const format of FORMATS) {
      it(`${format}: ошибка мутации не в позиции 0:0`, async function () {
        this.timeout(15000);
        const doc = await openOnDisk(fixtureText('bad-type', format), format);
        const diags = await waitForDiagnostics(doc.uri, (d) =>
          d.some((x) => x.code === 'scalar-expected'),
        );
        const d = diags.find((x) => x.code === 'scalar-expected')!;
        assert.strictEqual(d.source, 'zabbix');
        assert.ok(
          d.range.start.line !== 0 || d.range.start.character !== 0,
          `ошибка не должна быть в 0:0, получено ${d.range.start.line}:${d.range.start.character}`,
        );
      });
    }
  });

  describe('дополнение через vscode.executeCompletionItemProvider', () => {
    for (const format of FORMATS) {
      it(`${format}: ключи триггера внутри объекта (после последнего ключа)`, async function () {
        this.timeout(15000);
        const text = fixtureText('trigger', format);
        const [anchor, indent] = TRIGGER_LAST_KEY[format];
        const idx = text.indexOf(anchor);
        assert.ok(idx >= 0, `якорь не найден (${format})`);
        const withLine =
          text.slice(0, idx + anchor.length) + ' '.repeat(indent) + text.slice(idx + anchor.length);
        const doc = await openOnDisk(withLine, format);
        const labels = await completeLabels(doc, doc.positionAt(idx + anchor.length + indent));
        assert.ok(labels.includes('priority'), `нет priority в: ${labels.join(', ')}`);
        assert.ok(
          labels.includes('recovery_expression'),
          `нет recovery_expression в: ${labels.join(', ')}`,
        );
      });

      it(`${format}: константы priority после «${PRIORITY_VALUE[format]}»`, async function () {
        this.timeout(15000);
        const text = fixtureText('trigger', format);
        const marker = PRIORITY_VALUE[format];
        const idx = text.indexOf(marker);
        assert.ok(idx >= 0, `priority не найден (${format})`);
        const doc = await openOnDisk(text, format);
        const labels = await completeLabels(doc, doc.positionAt(idx + marker.length));
        for (const constant of ['INFO', 'WARNING', 'DISASTER']) {
          assert.ok(labels.includes(constant), `нет ${constant} в: ${labels.join(', ')}`);
        }
      });
    }
  });

  describe('команда revealInEditor', () => {
    for (const format of FORMATS) {
      it(`${format}: выделение на строке name: объекта`, async function () {
        this.timeout(20000);
        const doc = await openOnDisk(fixtureText('trigger', format), format);
        const nameLine = doc
          .getText()
          .split('\n')
          .findIndex((l) => l.includes(NAME_LINE[format]));
        assert.ok(nameLine >= 0, 'строка с именем не найдена');
        // Команда повторяется: модель дерева строится после события открытия
        // документа, и до этого revealInEditor молча ничего не делает.
        await waitUntil(async () => {
          await vscode.commands.executeCommand(
            'zabbix-template-workbench.revealInEditor',
            TRIGGER_UUID,
          );
          await new Promise((r) => setTimeout(r, 150));
          const editor = vscode.window.activeTextEditor;
          if (!editor || editor.document.uri.toString() !== doc.uri.toString()) return false;
          return editor.document
            .lineAt(editor.selection.start.line)
            .text.includes(NAME_LINE[format]);
        }, 8000);
        const editor = vscode.window.activeTextEditor!;
        assert.strictEqual(editor.selection.start.line, nameLine);
      });
    }
  });
});
