import { beforeEach, describe, expect, it } from 'vitest';
import * as fake from './fake-vscode';
import { activate } from '../../src/extension/extension';
import { TEMPLATE, TRIGGER_ID } from './template-3formats';

/** Кэши вида формы и версии файла ускоряют правки, но не должны отдавать устаревшее. */

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const states = (view: fake.FakeWebviewView) =>
  view.messages.filter((m) => (m as { type: string }).type === 'state') as Array<{
    version: string | null;
    kind: string;
    values: Record<string, unknown>;
  }>;

async function start() {
  const doc = new fake.FakeDocument('yaml', TEMPLATE.yaml);
  fake.documents.push(doc);
  activate({
    subscriptions: [],
    extensionUri: fake.Uri.file(process.cwd()),
    extensionPath: process.cwd(),
  } as never);
  for (const h of fake.handlers.get('open') ?? []) await h(doc);
  const view = fake.webviews.at(-1)!;
  const offset = doc.getText().indexOf('INFO') + 1;
  for (const h of fake.handlers.get('selection') ?? []) {
    await h({ textEditor: { document: doc }, selections: [{ active: doc.positionAt(offset) }] });
  }
  await wait(50);
  return { doc, view };
}

describe('кэши правки поля', () => {
  beforeEach(() => {
    fake.handlers.clear();
    fake.documents.length = 0;
    fake.webviews.length = 0;
  });

  it('серия правок поля даёт state с новыми значениями на каждую', async () => {
    const { view } = await start();
    const st = states(view).at(-1) as unknown as { nodeId: string };
    for (const text of ['a', 'ab', 'abc']) {
      await view.messageHandler!({
        type: 'edit',
        nodeId: st.nodeId,
        path: 'description',
        value: text,
      });
      await wait(50);
    }
    expect(
      states(view)
        .slice(-3)
        .map((s) => s.values.description),
    ).toEqual(['a', 'ab', 'abc']);
  });

  it('версия файла после правки текста обновляется (кэш версии сброшен)', async () => {
    const { doc, view } = await start();
    const before = states(view).at(-1)!.version;
    expect(before).not.toBeNull();
    const st = states(view).at(-1) as unknown as { nodeId: string };
    await view.messageHandler!({
      type: 'edit',
      nodeId: st.nodeId,
      path: 'description',
      value: 'x',
    });
    await wait(50);
    expect(states(view).at(-1)!.version).toBe(before); // из кэша, но та же
    doc.text = doc.text.replace(/version: '?[\d.]+'?/, "version: '6.0'");
    for (const h of fake.handlers.get('change') ?? []) await h({ document: doc });
    await wait(50);
    await view.messageHandler!({
      type: 'edit',
      nodeId: st.nodeId,
      path: 'description',
      value: 'y',
    });
    await wait(50);
    expect(states(view).at(-1)!.version).toBe('6.0');
  });

  it('вид формы после правки текста пересчитывается (кэш вида сброшен)', async () => {
    const { doc, view } = await start();
    const first = states(view).at(-1)!;
    expect(first.kind).toBe('trigger');
    expect(TRIGGER_ID).toBeDefined();
    doc.text = doc.text.replace('INFO', 'WARNING');
    for (const h of fake.handlers.get('change') ?? []) await h({ document: doc });
    await wait(50);
    const st = states(view).at(-1) as unknown as { nodeId: string };
    await view.messageHandler!({
      type: 'edit',
      nodeId: st.nodeId,
      path: 'description',
      value: 'z',
    });
    await wait(50);
    expect(states(view).at(-1)!.kind).toBe('trigger');
  });
});
