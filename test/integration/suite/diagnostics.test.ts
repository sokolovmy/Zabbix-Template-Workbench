import * as assert from 'assert';
import { describe, it } from './runner';
import * as vscode from 'vscode';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

const DEBOUNCE_MS = 250;

function waitForDiagnostics(
  uri: vscode.Uri,
  predicate: (diags: readonly vscode.Diagnostic[]) => boolean,
  timeoutMs = 5000,
): Promise<readonly vscode.Diagnostic[]> {
  return new Promise((resolve, reject) => {
    // Опрос + событие: состояние может уже соответствовать до регистрации
    // слушателя, а событие прихода пустой коллекции не гарантировано.
    const check = (): boolean => {
      const current = vscode.languages.getDiagnostics(uri);
      if (predicate(current)) {
        cleanup();
        resolve(current);
        return true;
      }
      return false;
    };

    const cleanup = (): void => {
      clearTimeout(timer);
      clearInterval(poll);
      disposable.dispose();
    };

    const timer = setTimeout(() => {
      cleanup();
      const current = vscode.languages.getDiagnostics(uri);
      reject(
        new Error(
          `Timed out after ${timeoutMs}ms waiting for diagnostics. Current: ${JSON.stringify(
            current.map((d) => d.message),
          )}`,
        ),
      );
    }, timeoutMs);

    const poll = setInterval(check, 100);

    const disposable = vscode.languages.onDidChangeDiagnostics((e) => {
      if (!e.uris.includes(uri)) return;
      check();
    });

    check();
  });
}

async function openDocument(content: string): Promise<vscode.TextDocument> {
  const file = path.join(
    os.tmpdir(),
    `zabbix-test-${Date.now()}-${Math.random().toString(36).slice(2)}.yaml`,
  );
  fs.writeFileSync(file, '');
  const doc = await vscode.workspace.openTextDocument(vscode.Uri.file(file));
  const editor = await vscode.window.showTextDocument(doc);
  await editor.edit((editBuilder) => {
    editBuilder.replace(
      new vscode.Range(0, 0, doc.lineCount - 1, Number.MAX_SAFE_INTEGER),
      content,
    );
  });
  return doc;
}

describe('Diagnostics integration', () => {
  it('shows validation errors for a bad-type mutant without external extensions', async function () {
    this.timeout(15000);
    const doc = await openDocument(
      "zabbix_export:\n  version: '8.2'\n  template_groups:\n    - uuid:\n              y: '2026'\n      name: Test\n",
    );
    const diags = await waitForDiagnostics(
      doc.uri,
      (d) => d.length > 0 && d.some((x) => x.message.includes('Invalid tag')),
    );
    assert.ok(diags.length > 0, 'expected at least one diagnostic');
    assert.ok(
      diags.some((d) => d.message.includes('Invalid tag')),
      `expected an "Invalid tag" diagnostic, got: ${diags.map((d) => d.message)}`,
    );
    assert.ok(
      diags.every((d) => d.source === 'zabbix'),
      'all diagnostics should have source "zabbix"',
    );
  });

  it('shows no diagnostics for a valid template', async function () {
    this.timeout(15000);
    const doc = await openDocument(
      "zabbix_export:\n  version: '8.2'\n  template_groups:\n    - uuid: a571c0d144b14fd4a87a9d9b2aa9fcd6\n      name: Templates\n  templates:\n    - uuid: c5fd214cdd0d4b3b8272e73b022ba5c2\n      template: Test\n      name: Test\n      groups:\n        - name: Templates\n",
    );
    await new Promise((r) => setTimeout(r, DEBOUNCE_MS + 300));
    const diags = vscode.languages.getDiagnostics(doc.uri);
    const errors = diags.filter((d) => d.severity === vscode.DiagnosticSeverity.Error);
    assert.strictEqual(
      errors.length,
      0,
      `expected no errors, got: ${errors.map((d) => d.message)}`,
    );
  });

  it('does not show diagnostics for non-zabbix documents', async function () {
    this.timeout(10000);
    const doc = await openDocument('foo: bar\nbaz: qux\n');
    await new Promise((r) => setTimeout(r, DEBOUNCE_MS + 300));
    const diags = vscode.languages.getDiagnostics(doc.uri);
    assert.strictEqual(
      diags.length,
      0,
      `expected no diagnostics, got: ${diags.map((d) => d.message)}`,
    );
  });

  it('debounces rapid edits and reports the latest version', async function () {
    this.timeout(15000);
    const doc = await openDocument(
      "zabbix_export:\n  version: '8.2'\n  template_groups:\n    - uuid:\n              y: '2026'\n      name: Test\n",
    );
    const diags1 = await waitForDiagnostics(
      doc.uri,
      (d) => d.length > 0 && d.some((x) => x.message.includes('Invalid tag')),
    );
    assert.ok(diags1.length > 0);

    const versionBefore = doc.version;
    const editor = await vscode.window.showTextDocument(doc);
    await editor.edit((editBuilder) => {
      editBuilder.replace(
        new vscode.Range(0, 0, doc.lineCount - 1, Number.MAX_SAFE_INTEGER),
        "zabbix_export:\n  version: '8.2'\n  template_groups:\n    - uuid: a571c0d144b14fd4a87a9d9b2aa9fcd6\n      name: Test\n",
      );
    });
    assert.notStrictEqual(doc.version, versionBefore, 'document version should have changed');

    const diags2 = await waitForDiagnostics(doc.uri, (d) => d.length === 0);
    assert.strictEqual(diags2.length, 0, 'diagnostics should be cleared after fixing');
  });
});
