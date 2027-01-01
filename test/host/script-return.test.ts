import { describe, expect, it } from 'vitest';
import * as fake from './fake-vscode';
import { activate } from '../../src/extension/extension';
import { TEMPLATE, TRIGGER_ID } from './template-3formats';

describe('возврат из редактора выражения', () => {
  it('выбранный в форме объект не меняется', async () => {
    fake.handlers.clear();
    fake.documents.length = fake.webviews.length = 0;
    const doc = new fake.FakeDocument('yaml', TEMPLATE.yaml);
    fake.documents.push(doc);
    activate({
      subscriptions: [],
      extensionUri: fake.Uri.file(process.cwd()),
      extensionPath: process.cwd(),
    } as never);
    for (const h of fake.handlers.get('open') ?? []) await h(doc);
    const editor = { document: doc, selection: { active: doc.positionAt(0) } };
    const activeEditor = (e: unknown) => fake.handlers.get('activeEditor')!.forEach((h) => h(e));
    activeEditor(editor);
    for (const h of fake.handlers.get('treeSelection') ?? [])
      h({ selection: [{ id: TRIGGER_ID }] });
    const view = fake.webviews[0]!;
    activeEditor({
      document: {
        uri: { scheme: 'zbx-script', toString: () => 's' },
        offsetAt: () => 0,
        getText: () => '',
        languageId: 'plaintext',
      },
      selection: { active: 0 },
    });
    activeEditor(editor);
    const last = view.messages.filter((m: any) => m.type === 'state').pop() as any;
    expect(last.nodeId).toBe(TRIGGER_ID);
  });
});
