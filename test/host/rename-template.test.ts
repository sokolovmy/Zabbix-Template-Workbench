import { describe, expect, it } from 'vitest';
import * as fake from './fake-vscode';
import { activate } from '../../src/extension/extension';
import { FORMATS, TEMPLATE } from './template-3formats';
import { locateObjects } from '../../src/core/form/locate';

describe('переименование шаблона через форму', () => {
  for (const format of FORMATS) {
    it(`${format}: выражения получают новое имя`, async () => {
      fake.handlers.clear();
      fake.documents.length = fake.webviews.length = fake.appliedEdits.length = 0;
      const doc = new fake.FakeDocument(format, TEMPLATE[format]);
      fake.documents.push(doc);
      activate({
        subscriptions: [],
        extensionUri: fake.Uri.file(process.cwd()),
        extensionPath: process.cwd(),
      } as never);
      for (const h of fake.handlers.get('open') ?? []) await h(doc);
      const tpl = locateObjects(TEMPLATE[format]).find((o) => o.kind === 'template')!;
      for (const h of fake.handlers.get('treeSelection') ?? [])
        h({ selection: [{ id: tpl.nodeId }] });
      const view = fake.webviews[0]!;
      view.messageHandler!({
        type: 'edit',
        nodeId: tpl.nodeId,
        path: 'template',
        value: 'Renamed',
      });
      await new Promise((r) => setTimeout(r, 50));
      expect(JSON.stringify(fake.appliedEdits).match(/Renamed/g)?.length).toBeGreaterThanOrEqual(
        format === 'yaml' ? 3 : 2,
      );
    });
  }
});
