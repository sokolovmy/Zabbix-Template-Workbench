import { describe, expect, it } from 'vitest';
import { parseDocument } from '../../src/core/document';
import { applyEdits } from '../../src/core/edit';
import { locateObjects } from '../../src/core/form/locate';
import { planReferenceUpdates } from '../../src/core/rename';
import { FORMATS, TEMPLATE, TRIGGER_ID } from '../host/template-3formats';

const opts = { schemasDir: 'schemas', version: '8.2' };
const trigger = (text: string) => locateObjects(text).find((o) => o.nodeId === TRIGGER_ID)!;
const rename = (text: string, change: object) =>
  [...planReferenceUpdates(text, '8.2', [change as never]).updates]
    .sort((a, b) => b.range.start - a.range.start)
    .reduce((t, u) => t.slice(0, u.range.start) + u.newText + t.slice(u.range.end), text);

describe.each(FORMATS)('%s: как в YAML', (format) => {
  const source = TEMPLATE[format];

  it('список из одной записи читается списком, параметры пишутся и читаются', () => {
    const item = locateObjects(source).find((o) => o.kind === 'item')!;
    const steps = [{ type: 'TRIM', parameters: ['q', 'w'] }];
    const out = applyEdits(
      source,
      [{ kind: 'set', path: [...item.editPath, 'preprocessing'], value: steps }],
      opts,
    ).text;
    expect(
      (locateObjects(out).find((o) => o.nodeId === item.nodeId)!.value as any).preprocessing,
    ).toEqual(steps);
    if (format === 'xml') expect(out).toContain('<parameter>q</parameter>');
  });

  it('переименование ключа с кавычками и & не ломает файл и выражения', () => {
    const key = 'new["a<b&c"]';
    const out = rename(source, {
      kind: 'item_key',
      host: 'T',
      oldValue: 'item.one',
      newValue: key,
    });
    expect(parseDocument(out, format).errors).toEqual([]);
    expect((trigger(out).value as any).expression).toContain(`/T/${key})`);
  });
});
