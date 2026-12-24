// Сортировка на экране не должна путать запись, которую правят.
import { describe, expect, it } from 'vitest';
import { JSDOM } from 'jsdom';
import { enhanceTables } from '../../src/webview/form/tableView';

describe('таблица macros', () => {
  it('по умолчанию отсортирована по первому столбцу, номера записей – из файла', () => {
    const row = (v: string) => `<tr class="form_row"><td></td><td><input value="${v}"></td></tr>`;
    const dom = new JSDOM(
      `<table class="table-forms" data-field-name="macros"><thead><tr><th></th><th>Macro</th></tr></thead><tbody>${row('{$B}')}${row('')}${row('{$A}')}<tr><td></td></tr></tbody></table>`,
    );
    Object.assign(globalThis, { document: dom.window.document });
    enhanceTables(dom.window.document);
    const rows = [...dom.window.document.querySelectorAll<HTMLElement>('tr.form_row')];
    expect(rows.map((r) => r.querySelector('input')!.value)).toEqual(['{$A}', '{$B}', '']);
    expect(rows.map((r) => r.dataset.row)).toEqual(['2', '0', '1']);
  });
});
