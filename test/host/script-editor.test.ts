import { beforeEach, describe, expect, it } from 'vitest';
import * as fake from './fake-vscode';
import { activate } from '../../src/extension/extension';
import {
  SCRIPT_APPLY_COMMAND,
  SCRIPT_DISCARD_COMMAND,
  changedSpan,
  scriptFileName,
} from '../../src/extension/scriptEditor';
import { TEMPLATE } from './template-3formats';

/** Шаг JavaScript открывается в отдельной вкладке VS Code; Apply/Discard – кнопки её заголовка. */

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function start(): Promise<fake.FakeWebviewView> {
  const doc = new fake.FakeDocument('yaml', TEMPLATE.yaml);
  fake.documents.push(doc);
  activate({
    subscriptions: [],
    extensionUri: fake.Uri.file(process.cwd()),
    extensionPath: process.cwd(),
  } as never);
  for (const h of fake.handlers.get('open') ?? []) await h(doc);
  return fake.webviews.at(-1)!;
}

const send = async (view: fake.FakeWebviewView, msg: unknown): Promise<void> => {
  await view.messageHandler!(msg);
  await wait(5);
};
const command = (id: string) => fake.handlers.get(`command:${id}`)![0]!;
const scriptDoc = () => fake.documents.find((d) => d.uri.scheme === 'zbx-script');
const results = (view: fake.FakeWebviewView) =>
  view.messages.filter((m) => (m as { type: string }).type === 'script-result');
const request = (over: Record<string, unknown> = {}) => ({
  type: 'edit-script',
  requestId: 1,
  nodeId: 'n1',
  key: 'preprocessing/0',
  name: 'vm.memory.util-step-1',
  value: 'return 1;',
  ...over,
});

describe('редактор скрипта в отдельной вкладке VS Code', () => {
  beforeEach(() => {
    fake.calls.length = 0;
    fake.handlers.clear();
    fake.documents.length = 0;
    fake.shown.length = 0;
    fake.webviews.length = 0;
    fake.executed.length = 0;
    fake.fsProviders.clear();
    fake.tabGroups.all.length = 0;
  });

  it('edit-script открывает виртуальный JS-файл рядом, с текстом скрипта', async () => {
    const view = await start();
    await send(view, request());
    const doc = scriptDoc()!;
    expect(doc).toBeDefined();
    expect(doc.uri.scheme).toBe('zbx-script');
    expect(doc.uri.path).toBe('/vm.memory.util-step-1.js');
    expect(doc.getText()).toBe('return 1;');
    const shown = fake.shown.find((s) => s.doc === doc)!;
    expect(shown.options).toMatchObject({ viewColumn: fake.ViewColumn.Beside, preview: false });
  });

  it('Apply отдаёт форме текущий текст редактора и закрывает вкладку без вопроса', async () => {
    const view = await start();
    await send(view, request({ requestId: 7 }));
    const doc = scriptDoc()!;
    doc.text = 'return value * 2;'; // пользователь правит буфер
    await command(SCRIPT_APPLY_COMMAND)(doc.uri);
    expect(results(view)).toEqual([
      {
        type: 'script-result',
        requestId: 7,
        nodeId: 'n1',
        value: 'return value * 2;',
        final: true,
      },
    ]);
    expect(fake.executed.some((e) => e.id === 'workbench.action.revertAndCloseActiveEditor')).toBe(
      true,
    );
  });

  it('Discard возвращает форме скрипт, бывший при открытии, и закрывает вкладку', async () => {
    const view = await start();
    await send(view, request({ requestId: 3, value: 'original' }));
    const doc = scriptDoc()!;
    doc.text = 'мусор';
    await command(SCRIPT_DISCARD_COMMAND)(doc.uri);
    expect(results(view)).toEqual([
      { type: 'script-result', requestId: 3, nodeId: 'n1', value: 'original', final: true },
    ]);
    expect(fake.executed.some((e) => e.id === 'workbench.action.revertAndCloseActiveEditor')).toBe(
      true,
    );
  });

  it('закрытие вкладки крестиком прекращает синхронизацию: Apply/Discard после этого ничего не делают', async () => {
    const view = await start();
    await send(view, request());
    const doc = scriptDoc()!;
    for (const h of fake.handlers.get('close') ?? []) await h(doc);
    await command(SCRIPT_APPLY_COMMAND)(doc.uri);
    await command(SCRIPT_DISCARD_COMMAND)(doc.uri);
    expect(results(view)).toHaveLength(0);
  });

  it('повторный клик по тому же шагу показывает ту же вкладку, результат – на новый запрос', async () => {
    const view = await start();
    await send(view, request({ requestId: 1 }));
    await send(view, request({ requestId: 2 }));
    expect(fake.documents.filter((d) => d.uri.scheme === 'zbx-script')).toHaveLength(1);
    await command(SCRIPT_APPLY_COMMAND)(scriptDoc()!.uri);
    expect(results(view)).toMatchObject([{ requestId: 2 }]);
  });

  const tabsOf = (uri: unknown): number =>
    fake.tabGroups.all.reduce(
      (n, g) => n + g.tabs.filter((t) => String(t.input.uri) === String(uri)).length,
      0,
    );

  it('быстрые клики подряд (до открытия вкладки) – одна вкладка, не несколько', async () => {
    const view = await start();
    // сообщения приходят без ожидания друг друга, как при серии кликов
    await Promise.all(
      [1, 2, 3, 4, 5].map((id) => view.messageHandler!(request({ requestId: id }))),
    );
    await wait(10);
    const docs = fake.documents.filter((d) => d.uri.scheme === 'zbx-script');
    expect(docs).toHaveLength(1);
    expect(tabsOf(docs[0]!.uri)).toBe(1);
    await command(SCRIPT_APPLY_COMMAND)(docs[0]!.uri);
    expect(results(view)).toMatchObject([{ requestId: 5 }]); // результат – на последний клик
  });

  it('повторный клик по уже открытой вкладке показывает её в той же группе, а не открывает ещё одну', async () => {
    const view = await start();
    await send(view, request({ requestId: 1 }));
    const doc = scriptDoc()!;
    for (let id = 2; id <= 6; id++) await send(view, request({ requestId: id }));
    expect(tabsOf(doc.uri)).toBe(1);
    const last = fake.shown.at(-1)!;
    expect(last.options).toMatchObject({ viewColumn: 2 }); // колонка, где вкладка уже лежит
  });

  it('после закрытия вкладки клик открывает её заново', async () => {
    const view = await start();
    await send(view, request({ requestId: 1 }));
    const doc = scriptDoc()!;
    for (const h of fake.handlers.get('close') ?? []) await h(doc);
    fake.documents.splice(fake.documents.indexOf(doc), 1);
    fake.tabGroups.all.length = 0;
    await send(view, request({ requestId: 2, value: 'again' }));
    expect(scriptDoc()!.getText()).toBe('again');
  });

  it('разные шаги – разные вкладки', async () => {
    const view = await start();
    await send(view, request({ requestId: 1, key: 'preprocessing/0', name: 'k-step-1' }));
    await send(view, request({ requestId: 2, key: 'preprocessing/1', name: 'k-step-2' }));
    const names = fake.documents
      .filter((d) => d.uri.scheme === 'zbx-script')
      .map((d) => d.uri.path);
    expect(names).toEqual(['/k-step-1.js', '/k-step-2.js']);
  });

  it('одинаковые имена разных шагов не затирают друг друга', async () => {
    const view = await start();
    await send(view, request({ requestId: 1, key: 'a', name: 'same' }));
    await send(view, request({ requestId: 2, key: 'b', name: 'same', value: 'two' }));
    const docs = fake.documents.filter((d) => d.uri.scheme === 'zbx-script');
    expect(new Set(docs.map((d) => d.uri.path)).size).toBe(2);
    expect(docs.map((d) => d.getText())).toEqual(['return 1;', 'two']);
  });

  describe('синхронизация поля формы и вкладки', () => {
    const edit = async (doc: fake.FakeDocument, text: string): Promise<void> => {
      doc.text = text;
      for (const h of fake.handlers.get('change') ?? []) await h({ document: doc });
    };
    const live = (view: fake.FakeWebviewView) =>
      results(view).filter((m) => (m as { final: boolean }).final === false);

    it('правка в поле формы (script-sync) сразу меняет текст открытой вкладки, без эха обратно', async () => {
      const view = await start();
      await send(view, request());
      await send(view, {
        type: 'script-sync',
        nodeId: 'n1',
        key: 'preprocessing/0',
        value: 'из формы',
      });
      expect(scriptDoc()!.getText()).toBe('из формы');
      await wait(200);
      expect(results(view)).toHaveLength(0); // своя же правка форме не возвращается
    });

    it('правка во вкладке уходит форме как промежуточный результат (серия нажатий – одним сообщением)', async () => {
      const view = await start();
      await send(view, request({ requestId: 4 }));
      const doc = scriptDoc()!;
      await edit(doc, 'a');
      await edit(doc, 'ab');
      await edit(doc, 'abc');
      expect(live(view)).toHaveLength(0); // ещё идёт серия
      await wait(250);
      expect(live(view)).toEqual([
        { type: 'script-result', requestId: 4, nodeId: 'n1', value: 'abc', final: false },
      ]);
    });

    it('вкладка остаётся открытой после промежуточных правок; Apply оставляет текущий текст', async () => {
      const view = await start();
      await send(view, request({ requestId: 4 }));
      const doc = scriptDoc()!;
      await edit(doc, 'mid');
      await wait(250);
      await command(SCRIPT_APPLY_COMMAND)(doc.uri);
      expect(results(view).at(-1)).toMatchObject({ value: 'mid', final: true });
    });

    it('правка вкладки, затем Discard: форма получает исходное значение', async () => {
      const view = await start();
      await send(view, request({ requestId: 4, value: 'orig' }));
      const doc = scriptDoc()!;
      await edit(doc, 'changed');
      await wait(250);
      await command(SCRIPT_DISCARD_COMMAND)(doc.uri);
      expect(results(view).at(-1)).toMatchObject({ value: 'orig', final: true });
    });

    it('синхронизация идёт в обе стороны подряд без зацикливания', async () => {
      const view = await start();
      await send(view, request());
      const doc = scriptDoc()!;
      await send(view, { type: 'script-sync', nodeId: 'n1', key: 'preprocessing/0', value: 'one' });
      await edit(doc, 'two');
      await wait(250);
      await send(view, {
        type: 'script-sync',
        nodeId: 'n1',
        key: 'preprocessing/0',
        value: 'three',
      });
      await wait(250);
      expect(doc.getText()).toBe('three');
      expect(live(view).map((m) => (m as { value: string }).value)).toEqual(['two']);
    });

    it('правка поля меняет во вкладке только изменившийся фрагмент, а не весь текст', async () => {
      const view = await start();
      await send(view, request({ value: 'var a = 1;\nreturn a;\n' }));
      const before = fake.appliedEdits.length;
      await send(view, {
        type: 'script-sync',
        nodeId: 'n1',
        key: 'preprocessing/0',
        value: 'var a = 12;\nreturn a;\n',
      });
      expect(fake.appliedEdits.length).toBe(before + 1);
      const [op] = (fake.appliedEdits.at(-1) as { ops: unknown[][] }).ops as Array<
        [string, unknown, { start: { character: number }; end: { character: number } }, string]
      >;
      expect(op![3]).toBe('2'); // вставлена одна цифра, остальной текст не затронут
      expect(op![2].end.character - op![2].start.character).toBe(0);
      expect(scriptDoc()!.getText()).toBe('var a = 12;\nreturn a;\n');
    });

    it('script-sync без открытой вкладки молча игнорируется', async () => {
      const view = await start();
      await send(view, { type: 'script-sync', nodeId: 'n1', key: 'preprocessing/0', value: 'x' });
      expect(scriptDoc()).toBeUndefined();
    });
  });

  it('changedSpan: общий префикс и суффикс не трогаются', () => {
    expect(changedSpan('abcdef', 'abXdef')).toEqual({ start: 2, endBefore: 3, endAfter: 3 });
    expect(changedSpan('abc', 'abc')).toEqual({ start: 3, endBefore: 3, endAfter: 3 });
    expect(changedSpan('', 'xyz')).toEqual({ start: 0, endBefore: 0, endAfter: 3 });
    expect(changedSpan('xyz', '')).toEqual({ start: 0, endBefore: 3, endAfter: 0 });
    expect(changedSpan('aaa', 'aaaa')).toEqual({ start: 3, endBefore: 3, endAfter: 4 });
    // применение: подставив фрагмент, получаем новый текст
    for (const [a, b] of [
      ['hello world', 'hello brave world'],
      ['x😀y', 'x😃y'],
      ['aXb', 'ab'],
    ] as const) {
      const { start, endBefore, endAfter } = changedSpan(a, b);
      expect(a.slice(0, start) + b.slice(start, endAfter) + a.slice(endBefore)).toBe(b);
    }
    // эмодзи не режется пополам
    const e = changedSpan('x😀y', 'x😃y');
    expect(e.start).toBe(1);
    expect(e.endBefore).toBe(3);
  });

  it('scriptFileName: безопасное имя с расширением .js', () => {
    expect(scriptFileName('vm.memory[util]/x y')).toBe('vm.memory-util-x-y.js');
    expect(scriptFileName('///')).toBe('script.js');
    expect(scriptFileName('a'.repeat(100)).length).toBe(63);
  });
});
