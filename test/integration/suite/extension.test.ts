import * as assert from 'assert';
import * as vscode from 'vscode';

describe('Extension activation', () => {
  it('extension is present and can be activated', async () => {
    const extension = vscode.extensions.getExtension('holse.zabbix-template-workbench');
    assert.ok(extension, 'extension not found');

    await extension.activate();
    assert.strictEqual(extension.isActive, true);
  });

  it('hello command runs without error', async () => {
    await vscode.commands.executeCommand('zabbix-template-workbench.hello');
  });
});
