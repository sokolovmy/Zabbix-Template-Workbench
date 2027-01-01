// @vitest-environment node
import { beforeAll, describe, expect, it } from 'vitest';
import path from 'node:path';
import { build } from 'esbuild';
import { JSDOM } from 'jsdom';
import type { FormKind, FormValue } from '../../src/contracts/view';
import { layoutForKind } from '../../src/core/form/layouts';

const root = path.resolve(__dirname, '../..');
let code = '';

beforeAll(async () => {
  const result = await build({
    entryPoints: [path.join(root, 'src/webview/form/webview.ts')],
    bundle: true,
    platform: 'browser',
    format: 'iife',
    target: 'es2022',
    write: false,
    logLevel: 'silent',
  });
  code = result.outputFiles[0].text;
});

interface Harness {
  doc: Document;
  win: JSDOM['window'];
  posted: { type: string; path?: string; value?: FormValue }[];
  state: (values: Record<string, FormValue>) => void;
  click: (el: Element) => void;
  change: (el: Element) => void;
}

function open(kind: FormKind, values: Record<string, FormValue>): Harness {
  const dom = new JSDOM(
    '<!doctype html><html><head><meta name="zbx-csp-nonce" content="n"></head><body><main id="form-root"></main></body></html>',
    { runScripts: 'outside-only', pretendToBeVisual: true },
  );
  const posted: Harness['posted'] = [];
  (dom.window as unknown as Record<string, unknown>).acquireVsCodeApi = () => ({
    postMessage: (m: Harness['posted'][number]) => posted.push(m),
    getState: () => undefined,
    setState: () => undefined,
  });
  dom.window.eval(code);
  const layout = layoutForKind(kind)!;
  const send = (v: Record<string, FormValue>): void => {
    dom.window.dispatchEvent(
      new dom.window.MessageEvent('message', {
        data: { type: 'state', kind, layout, values: v, version: '8.2', nodeId: 'n1' },
      }),
    );
  };
  send(values);
  const W = dom.window;
  return {
    doc: dom.window.document,
    win: dom.window,
    posted,
    state: send,
    click: (el) => el.dispatchEvent(new W.MouseEvent('click', { bubbles: true, cancelable: true })),
    change: (el) => el.dispatchEvent(new W.Event('change', { bubbles: true })),
  };
}

const edits = (h: Harness) => h.posted.filter((m) => m.type === 'edit');

describe('вкладки окна свойств', () => {
  it('клик по вкладке переключает панель и активную ссылку', () => {
    const h = open('template', {});
    const tags = h.doc.querySelector<HTMLElement>('a[data-tab="tags-tab"]')!;
    h.click(tags);
    expect(h.doc.getElementById('tags-tab')!.getAttribute('aria-hidden')).toBe('false');
    expect(h.doc.querySelector('.ui-tabs-panel[aria-hidden="false"]')!.id).toBe('tags-tab');
    expect(h.doc.querySelectorAll('.ui-tabs-active')).toHaveLength(1);
    expect(tags.closest('li')!.classList.contains('ui-tabs-active')).toBe(true);
  });

  it('выбранная вкладка переживает полную перерисовку', () => {
    const h = open('template', { tags: [] });
    h.click(h.doc.querySelector('a[data-tab="tags-tab"]')!);
    h.click(h.doc.querySelector('#tags-tab .element-table-add')!);
    h.state({ tags: [{ tag: '' }] });
    expect(h.doc.querySelector('.ui-tabs-panel[aria-hidden="false"]')!.id).toBe('tags-tab');
  });
});

describe('чекбокс Enabled', () => {
  it('нет ключа status – включён (значение по умолчанию ENABLED)', () => {
    const h = open('item', {});
    expect(h.doc.querySelector<HTMLInputElement>('input[name="status"]')!.checked).toBe(true);
  });

  it('status: DISABLED – выключен, ENABLED – включён', () => {
    const off = open('item', { status: 'DISABLED' });
    expect(off.doc.querySelector<HTMLInputElement>('input[name="status"]')!.checked).toBe(false);
    const on = open('item', { status: 'ENABLED' });
    expect(on.doc.querySelector<HTMLInputElement>('input[name="status"]')!.checked).toBe(true);
  });

  it('снятие и возврат галки пишут DISABLED / ENABLED', () => {
    const h = open('item', {});
    const box = h.doc.querySelector<HTMLInputElement>('input[name="status"]')!;
    box.checked = false;
    h.change(box);
    expect(edits(h).at(-1)).toMatchObject({ path: 'status', value: 'DISABLED' });
    box.checked = true;
    h.change(box);
    expect(edits(h).at(-1)).toMatchObject({ path: 'status', value: 'ENABLED' });
  });

  it('мягкое обновление state меняет галку по значению в документе', () => {
    const h = open('item', { status: 'ENABLED' });
    h.state({ status: 'DISABLED' });
    expect(h.doc.querySelector<HTMLInputElement>('input[name="status"]')!.checked).toBe(false);
    h.state({});
    expect(h.doc.querySelector<HTMLInputElement>('input[name="status"]')!.checked).toBe(true);
  });
});

describe('таблицы: Add / Remove / правка ячейки', () => {
  it('Add добавляет запись целиком в путь таблицы и рисует строку', () => {
    const h = open('template', { tags: [{ tag: 'a', value: '1' }] });
    h.click(h.doc.querySelector('#tags-tab .element-table-add')!);
    expect(edits(h).at(-1)).toEqual({
      type: 'edit',
      nodeId: 'n1',
      path: 'tags',
      value: [{ tag: 'a', value: '1' }, { tag: '' }],
    });
    h.state({ tags: [{ tag: 'a', value: '1' }, { tag: '' }] });
    expect(h.doc.querySelectorAll('#tags-tab tr.form_row')).toHaveLength(2);
  });

  it('Add работает и в пустой таблице', () => {
    const h = open('template', {});
    h.click(h.doc.querySelector('#tags-tab .element-table-add')!);
    expect(edits(h).at(-1)).toMatchObject({ path: 'tags', value: [{ tag: '' }, { tag: '' }] });
  });

  it('Remove удаляет нужную запись', () => {
    const h = open('template', { tags: [{ tag: 'a' }, { tag: 'b' }, { tag: 'c' }] });
    const rows = h.doc.querySelectorAll('#tags-tab tr.form_row');
    h.click(rows[1].querySelector('.element-table-remove')!);
    expect(edits(h).at(-1)).toMatchObject({ path: 'tags', value: [{ tag: 'a' }, { tag: 'c' }] });
    h.state({ tags: [{ tag: 'a' }, { tag: 'c' }] });
    expect(h.doc.querySelectorAll('#tags-tab tr.form_row')).toHaveLength(2);
  });

  it('правка ячейки шлёт всю таблицу по пути поля, а не «tag»', () => {
    const h = open('template', { tags: [{ tag: 'a', value: '1' }, { tag: 'b' }] });
    const input = h.doc.querySelectorAll<HTMLInputElement>(
      '#tags-tab tr.form_row input[name="tag"]',
    )[1];
    input.value = 'bb';
    h.change(input);
    expect(edits(h).at(-1)).toMatchObject({
      path: 'tags',
      value: [{ tag: 'a', value: '1' }, { tag: 'bb' }],
    });
    expect(edits(h).some((m) => m.path === 'tag')).toBe(false);
  });

  it('эхо state не затирает значения ячеек (мягкое обновление)', () => {
    const h = open('template', {
      tags: [
        { tag: 'a', value: '1' },
        { tag: 'b', value: '2' },
      ],
    });
    h.state({
      tags: [
        { tag: 'a', value: '1' },
        { tag: 'b', value: '2' },
      ],
    });
    const values = [
      ...h.doc.querySelectorAll<HTMLTextAreaElement>('#tags-tab textarea[name="value"]'),
    ].map((i) => i.value);
    expect(values).toEqual(['1', '2']);
  });
});

describe('тип макроса', () => {
  it('select Type содержит варианты и показывает текущий', () => {
    const h = open('template', { macros: [{ macro: '{$A}', type: 'SECRET_TEXT', value: 'x' }] });
    const select = h.doc.querySelector<HTMLSelectElement>('#macros-tab select[name="type"]')!;
    expect([...select.options].map((o) => o.value)).toEqual(['TEXT', 'SECRET_TEXT', 'VAULT']);
    expect(select.value).toBe('SECRET_TEXT');
  });

  it('смена типа пишет type в запись макроса', () => {
    const h = open('template', { macros: [{ macro: '{$A}', value: 'x' }] });
    const select = h.doc.querySelector<HTMLSelectElement>('#macros-tab select[name="type"]')!;
    expect(select.value).toBe('TEXT');
    select.value = 'VAULT';
    h.change(select);
    expect(edits(h).at(-1)).toMatchObject({
      path: 'macros',
      value: [{ macro: '{$A}', value: 'x', type: 'VAULT' }],
    });
  });
});

describe('препроцессинг', () => {
  const steps = [
    { type: 'MULTIPLIER', parameters: ['1'] },
    { type: 'TRIM', parameters: ['x'] },
    { type: 'RTRIM', parameters: ['y'] },
  ];

  it('нет шапки Name / Parameters / Custom on fail', () => {
    const h = open('item', { preprocessing: steps });
    expect(h.doc.querySelector('.preprocessing-list-head')).toBeNull();
    expect(h.doc.querySelectorAll('.preprocessing-list-item')).toHaveLength(3);
  });

  const items = (h: Harness) => [
    ...h.doc.querySelectorAll<HTMLElement>('.preprocessing-list-item'),
  ];
  const fire = (h: Harness, el: Element, type: string, clientY = 0): void => {
    el.dispatchEvent(new h.win.MouseEvent(type, { bubbles: true, cancelable: true, clientY }));
  };

  it('перетаскивание за ручку переставляет шаг (первый вниз, после третьего)', () => {
    const h = open('item', { preprocessing: steps });
    const li = items(h);
    fire(h, li[0].querySelector('.drag-icon')!, 'mousedown');
    expect(li[0].draggable).toBe(true);
    fire(h, li[0], 'dragstart');
    fire(h, li[2], 'dragover', 5); // rect в jsdom нулевой: clientY ≥ середины → после строки
    expect(li[2].classList.contains('zbx-drop-after')).toBe(true);
    fire(h, li[2], 'drop');
    expect(edits(h).at(-1)).toMatchObject({
      path: 'preprocessing',
      value: [steps[1], steps[2], steps[0]],
    });
  });

  it('перетаскивание вверх: третий перед первым', () => {
    const h = open('item', { preprocessing: steps });
    const li = items(h);
    fire(h, li[2].querySelector('.drag-icon')!, 'mousedown');
    fire(h, li[2], 'dragstart');
    fire(h, li[0], 'dragover', -5);
    expect(li[0].classList.contains('zbx-drop-before')).toBe(true);
    fire(h, li[0], 'drop');
    expect(edits(h).at(-1)).toMatchObject({ value: [steps[2], steps[0], steps[1]] });
  });

  it('без нажатия на ручку строка не перетаскивается', () => {
    const h = open('item', { preprocessing: steps });
    const li = items(h);
    fire(h, li[0], 'dragstart');
    fire(h, li[1], 'dragover');
    fire(h, li[1], 'drop');
    expect(edits(h)).toHaveLength(0);
  });

  it('строки обычной таблицы тоже переставляются', () => {
    const h = open('template', { tags: [{ tag: 'a' }, { tag: 'b' }] });
    const rows = [...h.doc.querySelectorAll<HTMLElement>('#tags-tab tr.form_row')];
    fire(h, rows[1].querySelector('.drag-icon')!, 'mousedown');
    fire(h, rows[1], 'dragstart');
    fire(h, rows[0], 'dragover', -1);
    fire(h, rows[0], 'drop');
    expect(edits(h).at(-1)).toMatchObject({ path: 'tags', value: [{ tag: 'b' }, { tag: 'a' }] });
  });
});

describe('параметры шагов препроцессинга', () => {
  const stepEl = (h: Harness, i = 0): HTMLElement =>
    h.doc.querySelectorAll<HTMLElement>('.preprocessing-list-item')[i]!;

  it('правка поля параметра пишет parameters[N], остальное не трогает', () => {
    const h = open('item', { preprocessing: [{ type: 'REGEX', parameters: ['a', 'b'] }] });
    const input = stepEl(h).querySelector<HTMLInputElement>('input[name="parameters[1]"]')!;
    input.value = 'out';
    h.change(input);
    expect(edits(h).at(-1)).toMatchObject({
      path: 'preprocessing',
      value: [{ type: 'REGEX', parameters: ['a', 'out'] }],
    });
  });

  it('смена типа сбрасывает параметры и перерисовывает поля нового типа', () => {
    const h = open('item', { preprocessing: [{ type: 'REGEX', parameters: ['a', 'b'] }] });
    const select = stepEl(h).querySelector<HTMLSelectElement>('select[name="type"]')!;
    select.value = 'MULTIPLIER';
    h.change(select);
    const sent = edits(h).at(-1)!;
    expect(sent.value).toEqual([{ type: 'MULTIPLIER', parameters: [''] }]);
    h.state({ preprocessing: sent.value as never });
    const fields = stepEl(h).querySelectorAll('input[name^="parameters["]');
    expect(fields).toHaveLength(1);
    expect(fields[0]!.getAttribute('placeholder')).toBe('number');
  });

  it('тип без параметров убирает ключ parameters и поля', () => {
    const h = open('item', { preprocessing: [{ type: 'REGEX', parameters: ['a', 'b'] }] });
    const select = stepEl(h).querySelector<HTMLSelectElement>('select[name="type"]')!;
    select.value = 'SIMPLE_CHANGE';
    h.change(select);
    expect(edits(h).at(-1)!.value).toEqual([{ type: 'SIMPLE_CHANGE' }]);
  });

  it('Add шага: новый шаг сразу с параметрами своего типа', () => {
    const h = open('item', {});
    h.click(h.doc.querySelector('#preprocessing .element-table-add')!);
    expect(edits(h).at(-1)!.value).toEqual([{ type: 'REGEX', parameters: ['', ''] }]);
  });

  it('SNMP walk to JSON: Add группы и Remove группы', () => {
    const steps = [{ type: 'SNMP_WALK_TO_JSON', parameters: ['a', '.1', '0', 'b', '.2', '1'] }];
    const h = open('item', { preprocessing: steps as never });
    h.click(stepEl(h).querySelector('.step-group-add')!);
    const added = (edits(h).at(-1)!.value as any)[0].parameters as string[];
    expect(added).toEqual(['a', '.1', '0', 'b', '.2', '1', '', '', '0']);
    h.state({ preprocessing: edits(h).at(-1)!.value as never });
    expect(stepEl(h).querySelectorAll('.step-group-row')).toHaveLength(3);
    h.click(stepEl(h).querySelectorAll('.step-group-remove')[0]!);
    expect((edits(h).at(-1)!.value as any)[0].parameters).toEqual(['b', '.2', '1', '', '', '0']);
  });

  it('CSV: чекбокс header row пишет 1/0', () => {
    const h = open('item', {
      preprocessing: [{ type: 'CSV_TO_JSON', parameters: [',', '', '0'] }],
    });
    const box = stepEl(h).querySelector<HTMLInputElement>('input[name="parameters[2]"]')!;
    box.checked = true;
    h.change(box);
    expect((edits(h).at(-1)!.value as any)[0].parameters).toEqual([',', '', '1']);
  });

  it('Prometheus: смена output на label показывает поле label', () => {
    const h = open('item', {
      preprocessing: [{ type: 'PROMETHEUS_PATTERN', parameters: ['m', 'value', ''] }],
    });
    const select = stepEl(h).querySelector<HTMLSelectElement>('select[name="parameters[1]"]')!;
    select.value = 'label';
    h.change(select);
    h.state({ preprocessing: edits(h).at(-1)!.value as never });
    expect(stepEl(h).querySelector('input[name="parameters[2]"]')).not.toBeNull();
  });

  it('эхо state не затирает значения полей параметров', () => {
    const steps = [{ type: 'REGEX', parameters: ['a', 'b'] }];
    const h = open('item', { preprocessing: steps as never });
    h.state({ preprocessing: steps as never });
    const vals = [
      ...stepEl(h).querySelectorAll<HTMLInputElement>('input[name^="parameters["]'),
    ].map((i) => i.value);
    expect(vals).toEqual(['a', 'b']);
  });

  it('Custom on fail: выбор DISCARD_VALUE убирает error_handler_params', () => {
    const h = open('item', {
      preprocessing: [
        {
          type: 'MULTIPLIER',
          parameters: ['1'],
          error_handler: 'CUSTOM_VALUE',
          error_handler_params: '0',
        },
      ],
    });
    const select = stepEl(h).querySelector<HTMLSelectElement>('select[name="error_handler"]')!;
    select.value = 'DISCARD_VALUE';
    h.change(select);
    expect(edits(h).at(-1)!.value).toEqual([
      { type: 'MULTIPLIER', parameters: ['1'], error_handler: 'DISCARD_VALUE' },
    ]);
  });
});

describe('вкладка Item: состав полей зависит от type', () => {
  const rowIds = (h: Harness): string[] =>
    [...h.doc.querySelectorAll<HTMLElement>('#item-tab .form-grid > *')].map(
      (el) => el.id || el.className,
    );
  const has = (h: Harness, name: string): boolean =>
    h.doc.querySelector(`[name="${name}"]`) !== null;

  it('смена type + ответ расширения перестраивает поля (SNMP agent → snmp_oid)', () => {
    const h = open('item', { type: 'ZABBIX_PASSIVE', key: 'k' });
    expect(has(h, 'snmp_oid')).toBe(false);
    const select = h.doc.querySelector<HTMLSelectElement>('select[name="type"]')!;
    select.value = 'SNMP_AGENT';
    h.change(select);
    const sent = edits(h).at(-1)!;
    expect(sent).toMatchObject({ path: 'type', value: 'SNMP_AGENT' });
    // расширение отвечает `state` уже с новым type
    h.state({ type: 'SNMP_AGENT', key: 'k' });
    expect(has(h, 'snmp_oid')).toBe(true);
    expect(has(h, 'delay')).toBe(true);
  });

  it('и обратно: поля прежнего типа исчезают', () => {
    const h = open('item', { type: 'HTTP_AGENT' });
    expect(has(h, 'url')).toBe(true);
    const select = h.doc.querySelector<HTMLSelectElement>('select[name="type"]')!;
    select.value = 'ZABBIX_PASSIVE';
    h.change(select);
    h.state({ type: 'ZABBIX_PASSIVE' });
    expect(has(h, 'url')).toBe(false);
    expect(rowIds(h).length).toBeGreaterThan(0);
  });

  it('нет ключа type – это Zabbix agent: delay и timeout видны', () => {
    const h = open('item', {});
    expect(has(h, 'delay')).toBe(true);
    expect(has(h, 'timeout')).toBe(true);
    expect(has(h, 'url')).toBe(false);
  });

  it('нет value_type – числовой тип: trends виден; LOG/TEXT – скрыт', () => {
    expect(has(open('item', {}), 'trends')).toBe(true);
    expect(has(open('item', { value_type: 'TEXT' }), 'trends')).toBe(false);
  });

  it('на вкладке Preprocessing нет «Type of information»', () => {
    const h = open('item', {});
    expect(h.doc.querySelector('#preprocessing-tab select[name="value_type"]')).toBeNull();
    expect(h.doc.querySelectorAll('select[name="value_type"]')).toHaveLength(1);
  });
});

describe('редактор JavaScript-шага в отдельной вкладке VS Code', () => {
  const step = { type: 'JAVASCRIPT', parameters: ['return 1;'] };
  const requests = (h: Harness) => h.posted.filter((m) => m.type === 'edit-script') as any[];
  const result = (
    h: Harness,
    requestId: number,
    value: string,
    nodeId = 'n1',
    final = true,
  ): void => {
    h.win.dispatchEvent(
      new h.win.MessageEvent('message', {
        data: { type: 'script-result', requestId, nodeId, value, final },
      }),
    );
  };
  const syncs = (h: Harness) => h.posted.filter((m) => m.type === 'script-sync') as any[];

  it('кнопка Edit просит расширение открыть скрипт; своего окна в панели нет', () => {
    const h = open('item', { key: 'vm.cpu', preprocessing: [step] });
    h.click(h.doc.querySelector('.js-script-edit')!);
    h.click(h.doc.querySelector('.js-script-edit')!);
    expect(requests(h)).toHaveLength(2);
    expect(requests(h)[0]).toMatchObject({
      type: 'edit-script',
      nodeId: 'n1',
      key: 'preprocessing/0',
      name: 'vm.cpu-step-1',
      value: 'return 1;',
    });
    expect(requests(h)[1].requestId).not.toBe(requests(h)[0].requestId);
    expect(h.doc.querySelector('.zbx-script-dialog')).toBeNull();
    expect(edits(h)).toHaveLength(0);
  });

  it('клик по самому полю вкладку не открывает – в нём печатают', () => {
    const h = open('item', { preprocessing: [step] });
    h.click(h.doc.querySelector('textarea[name="parameters[0]"]')!);
    expect(requests(h)).toHaveLength(0);
  });

  it('правка прямо в поле пишет parameters[0] шага (список остаётся списком)', () => {
    const h = open('item', { preprocessing: [{ type: 'MULTIPLIER', parameters: ['2'] }, step] });
    const field = h.doc.querySelector<HTMLTextAreaElement>('textarea[name="parameters[0]"]')!;
    field.value = 'return 1;\nreturn 2;';
    h.change(field);
    expect(edits(h).at(-1)).toMatchObject({
      path: 'preprocessing',
      value: [
        { type: 'MULTIPLIER', parameters: ['2'] },
        { type: 'JAVASCRIPT', parameters: ['return 1;\nreturn 2;'] },
      ],
    });
  });

  it('inline-правка не перерисовывает форму (фокус остаётся в поле)', () => {
    const h = open('item', { preprocessing: [step] });
    const field = h.doc.querySelector<HTMLTextAreaElement>('textarea[name="parameters[0]"]')!;
    field.value = 'return 1; // x';
    h.change(field);
    h.state({ preprocessing: [{ type: 'JAVASCRIPT', parameters: ['return 1; // x'] }] });
    expect(h.doc.querySelector('textarea[name="parameters[0]"]')).toBe(field);
    expect(field.value).toBe('return 1; // x');
  });

  it('script-result (Apply) записывает скрипт в parameters[0] нужного шага', () => {
    const steps = [{ type: 'MULTIPLIER', parameters: ['2'] }, step];
    const h = open('item', { preprocessing: steps as never });
    h.click(h.doc.querySelector('.js-script-edit')!);
    const { requestId } = requests(h)[0];
    result(h, requestId, 'return value * 2;');
    expect(edits(h).at(-1)).toMatchObject({
      path: 'preprocessing',
      value: [steps[0], { type: 'JAVASCRIPT', parameters: ['return value * 2;'] }],
    });
  });

  const pause = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

  it('правка прямо в поле сообщает расширению (script-sync) после паузы в наборе', async () => {
    const h = open('item', { preprocessing: [{ type: 'MULTIPLIER', parameters: ['2'] }, step] });
    const field = h.doc.querySelector<HTMLTextAreaElement>('textarea[name="parameters[0]"]')!;
    field.value = 'return 42;';
    h.change(field);
    expect(syncs(h)).toHaveLength(0); // не на каждую букву
    await pause(150);
    expect(syncs(h)).toEqual([
      { type: 'script-sync', nodeId: 'n1', key: 'preprocessing/1', value: 'return 42;' },
    ]);
  });

  it('серия нажатий – одно сообщение с последним текстом, а не по одному на букву', async () => {
    const h = open('item', { preprocessing: [step] });
    const field = h.doc.querySelector<HTMLTextAreaElement>('textarea[name="parameters[0]"]')!;
    for (const text of ['r', 're', 'ret', 'retu', 'return']) {
      field.value = text;
      h.change(field);
    }
    await pause(150);
    expect(syncs(h).map((m) => m.value)).toEqual(['return']);
  });

  it('промежуточные правки из вкладки обновляют поле и не отправляются обратно (нет зацикливания)', () => {
    const h = open('item', { preprocessing: [step] });
    h.click(h.doc.querySelector('.js-script-edit')!);
    const { requestId } = requests(h)[0];
    result(h, requestId, 'draft 1', 'n1', false);
    result(h, requestId, 'draft 2', 'n1', false);
    expect((edits(h).at(-1)!.value as any)[0].parameters).toEqual(['draft 2']);
    h.state({ preprocessing: edits(h).at(-1)!.value as never });
    expect(h.doc.querySelector<HTMLTextAreaElement>('textarea[name="parameters[0]"]')!.value).toBe(
      'draft 2',
    );
    expect(syncs(h)).toHaveLength(0);
    // после промежуточных правок запрос жив: итоговый Apply/Discard всё ещё применяется
    result(h, requestId, 'final', 'n1', true);
    expect((edits(h).at(-1)!.value as any)[0].parameters).toEqual(['final']);
    result(h, requestId, 'late', 'n1', true);
    expect((edits(h).at(-1)!.value as any)[0].parameters).toEqual(['final']);
  });

  it('результат применяется по адресу шага, даже если форму успели перерисовать', () => {
    const h = open('item', { preprocessing: [step, { ...step, parameters: ['b'] }] });
    h.click(h.doc.querySelectorAll('.js-script-edit')[1]!);
    const { requestId } = requests(h)[0];
    h.state({ preprocessing: [step, { ...step, parameters: ['b'] }], status: 'DISABLED' });
    result(h, requestId, 'new');
    expect((edits(h).at(-1)!.value as any)[1].parameters).toEqual(['new']);
    expect((edits(h).at(-1)!.value as any)[0].parameters).toEqual(['return 1;']);
  });

  it('Discard молчит; результат чужого узла или повторный – игнорируется', () => {
    const h = open('item', { preprocessing: [step] });
    h.click(h.doc.querySelector('.js-script-edit')!);
    const { requestId } = requests(h)[0];
    result(h, requestId, 'x', 'other-node');
    result(h, 999, 'x');
    expect(edits(h)).toHaveLength(0);
    result(h, requestId, 'ok');
    result(h, requestId, 'again');
    expect(edits(h)).toHaveLength(1);
  });

  it('после Apply из вкладки поле (3 строки) показывает новый скрипт целиком', () => {
    const h = open('item', { preprocessing: [step] });
    h.state({ preprocessing: [{ type: 'JAVASCRIPT', parameters: ['return 5;\nreturn 6;'] }] });
    const field = h.doc.querySelector<HTMLTextAreaElement>('textarea[name="parameters[0]"]')!;
    expect(field.value).toBe('return 5;\nreturn 6;');
    expect(field.rows).toBe(3);
    const editor = h.doc.querySelector('.zbx-code-field-cell .cm-content')!;
    expect(editor.textContent).toContain('return 6;');
  });
});

describe('зависимости триггера', () => {
  it('выбор в Add dependency отправляет правку с выражением триггера', () => {
    const h = open('trigger', {});
    const layout = {
      ...layoutForKind('trigger')!,
      completions: {
        macros: [],
        keys: [],
        triggers: [{ name: 'CPU high', expression: 'b>1', recovery_expression: '' }],
      },
    };
    h.win.dispatchEvent(
      new h.win.MessageEvent('message', {
        data: { type: 'state', kind: 'trigger', layout, values: {}, version: '8.2', nodeId: 'n1' },
      }),
    );
    const select = h.doc.querySelector<HTMLSelectElement>('select.zbx-dep-add')!;
    select.value = '0';
    h.change(select);
    expect(edits(h)).toContainEqual(
      expect.objectContaining({
        path: 'dependencies',
        value: [{ name: 'CPU high', expression: 'b>1' }],
      }),
    );
  });
});

/** Раскрыть свёрнутые строки: скрытое поле нельзя сфокусировать, как и в браузере. */
const unfold = (h: Harness): void => {
  h.doc.querySelectorAll('[hidden]').forEach((el) => el.removeAttribute('hidden'));
};

describe('overrides', () => {
  const overrides: FormValue[] = [
    {
      name: 'a',
      step: '1',
      filter: { conditions: [{ macro: '{#A}', value: 'x' }] },
      operations: [{ operator: 'LIKE', value: 'v', discover: 'NO_DISCOVER', tags: [{ tag: 't' }] }],
    },
    { name: 'b', step: '2', operations: [{ operationobject: 'HOST_PROTOTYPE' }] },
  ];
  const tableOf = (h: Harness, name: string, n = 0): HTMLTableElement =>
    h.doc.querySelectorAll<HTMLTableElement>(`#overrides-tab table[data-field-name="${name}"]`)[n]!;
  const last = (h: Harness): any => edits(h).at(-1)!.value;
  const addButton = (table: HTMLTableElement): Element =>
    table.querySelector(':scope > tbody > tr:last-child .element-table-add')!;

  it('показывает фильтр, теги и чекбокс Stop processing', () => {
    const h = open('discovery-rule', { overrides });
    expect(
      tableOf(h, 'filter.conditions').querySelector<HTMLTextAreaElement>('[name="macro"]')!.value,
    ).toBe('{#A}');
    expect(tableOf(h, 'tags').querySelector<HTMLInputElement>('[name="tag"]')!.value).toBe('t');
    expect(h.doc.querySelector<HTMLInputElement>('input[name="stop"]')!.type).toBe('checkbox');
    expect(h.doc.querySelector<HTMLInputElement>('[data-leaf="discover"]:checked')!.value).toBe(
      'NO_DISCOVER',
    );
    expect(h.doc.querySelector('#overrides-tab')!.textContent).not.toContain('[object Object]');
  });

  it('Stop processing пишет STOP и убирает ключ', () => {
    const h = open('discovery-rule', { overrides });
    const box = h.doc.querySelector<HTMLInputElement>('input[name="stop"]')!;
    box.checked = true;
    h.change(box);
    expect(last(h)[0].stop).toBe('STOP');
    box.checked = false;
    h.change(box);
    expect(last(h)[0]).not.toHaveProperty('stop');
  });

  it('новый override получает step, Add тега идёт в нужную операцию', () => {
    const h = open('discovery-rule', { overrides });
    h.click(addButton(tableOf(h, 'overrides')));
    expect(last(h)[2]).toMatchObject({ name: '', step: '3' });
    const second = open('discovery-rule', { overrides });
    second.click(addButton(tableOf(second, 'filter.conditions', 1)));
    expect(last(second)[1].filter.conditions).toEqual([
      { macro: '', value: '' },
      { macro: '', value: '' },
    ]);
    expect(last(second)[0].filter.conditions).toHaveLength(1);
  });

  it('смена объекта операции убирает неприменимые поля', () => {
    const h = open('discovery-rule', { overrides });
    const select = h.doc.querySelector<HTMLSelectElement>('select[name="operationobject"]')!;
    select.value = 'GRAPH_PROTOTYPE';
    h.change(select);
    expect(last(h)[0].operations[0]).not.toHaveProperty('tags');
    expect(last(h)[0].operations[0].discover).toBe('NO_DISCOVER');
  });

  it('FORMULA добавляет метки условиям', () => {
    const h = open('discovery-rule', {
      overrides: [{ name: 'f', filter: { conditions: [{ macro: '{#A}' }, { macro: '{#B}' }] } }],
    });
    const select = h.doc.querySelector<HTMLSelectElement>(
      '#overrides-tab select[name="filter.evaltype"]',
    )!;
    select.value = 'FORMULA';
    h.change(select);
    expect(last(h)[0].filter).toMatchObject({
      evaltype: 'FORMULA',
      conditions: [{ formulaid: 'A' }, { formulaid: 'B' }],
    });
  });

  it('Type of calculation – внутри override и только при нескольких условиях', () => {
    const one = open('discovery-rule', { overrides });
    expect(one.doc.querySelector('#overrides-tab select[name="filter.evaltype"]')).toBeNull();
    const two = structuredClone(overrides) as any[];
    two[0].filter.conditions.push({ macro: '{#B}', value: 'y' });
    const h = open('discovery-rule', { overrides: two });
    const select = h.doc.querySelector<HTMLSelectElement>(
      '#overrides-tab select[name="filter.evaltype"]',
    )!;
    expect(select.closest('tr')!.classList.contains('form_row-details')).toBe(true);
    expect(select.parentElement!.querySelector('output')!.textContent).toBe('A and B');
    select.value = 'OR';
    h.change(select);
    expect(last(h)[0].filter.evaltype).toBe('OR');
    unfold(h);
    select.focus();
    expect(h.posted.filter((m) => m.type === 'reveal').at(-1)!.path).toBe(
      'overrides.0.filter.evaltype',
    );
  });

  it('фокус на поле сообщает его путь', () => {
    const h = open('discovery-rule', { overrides });
    unfold(h);
    tableOf(h, 'tags').querySelector<HTMLInputElement>('[name="tag"]')!.focus();
    expect(h.posted.filter((m) => m.type === 'reveal').at(-1)!.path).toBe(
      'overrides.0.operations.0.tags.0.tag',
    );
  });
});

describe('фильтр правила обнаружения', () => {
  it('формула в одной строке с типом расчёта и активна только для Custom expression', () => {
    const h = open('discovery-rule', {
      'filter.conditions': [{ macro: '{#A}' }, { macro: '{#B}' }, { macro: '{#A}' }],
    });
    expect(h.doc.querySelector('#lldrule-filters-tab output')!.textContent).toBe('(A or C) and B');
    expect(h.doc.querySelector('input[name="filter.formula"]')).toBeNull();
    h.state({ 'filter.evaltype': 'FORMULA', 'filter.formula': 'A' });
    const after = h.doc.querySelector<HTMLInputElement>(
      '#lldrule-filters-tab input[name="filter.formula"]',
    )!;
    expect([after.disabled, after.value]).toEqual([false, 'A']);
  });
});

describe('telemetry query', () => {
  const values = {
    'type': 'TELEMETRY_QUERY',
    'query.signal_type': 'LOGS',
    'query.columns': [{ column: 'Body' }],
    'query.aggregated_columns': [{ alias: 'n' }],
    'query.filter.conditions': [
      { column: 'LogAttributes', attribute_key: 'k', operator: 'EXISTS' },
    ],
  };
  const table = (h: Harness, name: string): HTMLElement =>
    h.doc.querySelector<HTMLElement>(`table[data-field-name="${name}"]`)!;
  const options = (el: Element): string[] =>
    Array.from(el.querySelectorAll('option')).map((o) => o.value);

  it('колонки, операторы и поля записи зависят от выбора', () => {
    const h = open('item', values);
    expect(options(table(h, 'query.columns').querySelector('select')!)).toContain('Body');
    expect(table(h, 'query.columns').querySelector('[name="attribute_key"]')).toBeNull();
    const aggregated = table(h, 'query.aggregated_columns');
    expect(aggregated.querySelector<HTMLSelectElement>('[name="function"]')!.value).toBe('COUNT');
    expect(aggregated.querySelector('[name="column"]')).toBeNull();
    const conditions = table(h, 'query.filter.conditions');
    expect(options(conditions.querySelector('[name="operator"]')!)).toEqual([
      'EQUAL',
      'NOT_EQUAL',
      'EXISTS',
    ]);
    expect(conditions.querySelector('[name="value"]')).toBeNull();
  });

  it('percentile пишется списком, смена категории перестраивает списки', () => {
    const h = open('item', {
      ...values,
      'query.aggregated_columns': [{ function: 'PERCENTILE', column: 'Timestamp', alias: 'p' }],
    });
    const input = table(h, 'query.aggregated_columns').querySelector<HTMLInputElement>(
      '[name="parameters"]',
    )!;
    input.value = '95';
    h.change(input);
    expect((edits(h).at(-1)!.value as any)[0].parameters).toEqual(['95']);
    const category = h.doc.querySelector<HTMLSelectElement>('select[name="query.signal_type"]')!;
    category.value = 'TRACES';
    h.change(category);
    h.state({ ...values, 'query.signal_type': 'TRACES' });
    expect(options(table(h, 'query.columns').querySelector('select')!)).toContain('SpanName');
  });
});

describe('пустой фильтр override', () => {
  it('правка пустой строки создаёт условие', () => {
    const h = open('discovery-rule', { overrides: [{ name: 'f', step: '1' }] });
    const macro = h.doc.querySelector<HTMLTextAreaElement>(
      '#overrides-tab table[data-field-name="filter.conditions"] [name="macro"]',
    )!;
    macro.value = '{#X}';
    h.change(macro);
    const sent = h.posted.filter((m) => m.type === 'edit').at(-1) as any;
    expect(sent.value[0].filter.conditions).toEqual([{ macro: '{#X}' }]);
  });
});

describe('операция override как в Zabbix', () => {
  const overrides: FormValue[] = [
    {
      name: 'f',
      step: '1',
      operations: [
        { operationobject: 'ITEM_PROTOTYPE', delay: '1m' },
        { operationobject: 'ITEM_PROTOTYPE', status: 'ENABLED' },
      ],
    },
  ];
  const sent = (h: Harness): any =>
    (h.posted.filter((m) => m.type === 'edit').at(-1) as any).value[0].operations;
  const get = (h: Harness, selector: string, n = 0): HTMLInputElement =>
    h.doc.querySelectorAll<HTMLInputElement>(`#overrides-tab ${selector}`)[n]!;

  it('чекбокс включает поле, кнопки меняют свою операцию', () => {
    const h = open('discovery-rule', { overrides });
    const box = get(h, '[data-override="status"]');
    box.checked = true;
    h.change(box);
    expect(sent(h)[0].status).toBe('ENABLED');
    const no = get(h, '[data-leaf="status"][value="DISABLED"]');
    no.checked = true;
    h.change(no);
    expect(sent(h)[1].status).toBe('DISABLED');
  });

  it('снятый чекбокс убирает поле; интервал пишется в операцию', () => {
    const h = open('discovery-rule', { overrides });
    const main = get(h, '[data-int-main]');
    main.value = '5m';
    h.change(main);
    expect(sent(h)[0].delay).toBe('5m');
    const box = get(h, '[data-override="status"]', 1);
    box.checked = false;
    h.change(box);
    expect(sent(h)[1]).not.toHaveProperty('status');
  });
});

describe('отправка набранного текста', () => {
  it('уходит при выходе из поля, а не на каждое нажатие', () => {
    const h = open('item', { name: 'a', key: 'k' });
    const key = h.doc.querySelector<HTMLTextAreaElement | HTMLInputElement>('[name="key"]')!;
    const edits = () => h.posted.filter((m) => m.type === 'edit');
    key.focus();
    for (const value of ['n', 'ne', 'new']) {
      key.value = value;
      key.dispatchEvent(new h.doc.defaultView!.Event('input', { bubbles: true }));
    }
    expect(edits()).toHaveLength(0);
    key.blur();
    expect(edits()).toEqual([expect.objectContaining({ path: 'key', value: 'new' })]);
  });
});

describe('JavaScript в шаге препроцессинга', () => {
  it('поле шага – редактор кода с подсветкой', () => {
    const h = open('item', {
      preprocessing: [{ type: 'JAVASCRIPT', parameters: ['return value;'] }],
    });
    const editor = h.doc.querySelector('.zbx-code-field-cell .cm-editor');
    expect(editor?.textContent).toContain('return value;');
  });
});
