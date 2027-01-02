import * as assert from 'assert';
import { describe, it } from './runner';
import * as vscode from 'vscode';

describe('Extension activation', () => {
  it('extension is present and can be activated', async () => {
    const extension = vscode.extensions.getExtension('holse.zabbix-template-workbench');
    assert.ok(extension, 'extension not found');

    await extension.activate();
    assert.strictEqual(extension.isActive, true);
  });
});
