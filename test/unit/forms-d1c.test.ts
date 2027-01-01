/**
 * Юнит-тесты вложенных блоков без диалогов (`src/webview/form/render.ts`):
 * multiselect с поиском (выбор объекта), шаги препроцессинга списком
 * `.preprocessing-list` с раскрытием Custom on fail на месте, вложенные
 * колонки `TableColumn.columns` и раскрывающиеся строки таблиц (карточки
 * overrides), отсутствие модальных окон.
 */
import { describe, expect, it } from 'vitest';
import type { FormLayout, FormValue } from '../../src/contracts/view';
import { itemLayout } from '../../src/core/forms/item.layout';
import { renderFormHtml } from '../../src/webview/form/render';
import { itemMock } from '../../src/webview/form/item.mock';
import { itemMockD1c, itemMockD1cOptions } from '../../src/webview/form/item.mock-d1c';

const V82 = { version: '8.2' };
const D1C = { ...V82, options: itemMockD1cOptions };

describe('D1c: выбор объекта с поиском (multiselect)', () => {
  const rendered = renderFormHtml(itemLayout, itemMockD1c, D1C);

  it('value map – multiselect с опциями и списком', () => {
    expect(rendered).toContain('class="multiselect-control"');
    expect(rendered).toContain('data-field-type="multiselect"');
    expect(rendered).toContain('data-option-source="valuemaps"');
    expect(rendered).toContain(
      '<ul class="multiselect-available multiselect-suggest" role="listbox"',
    );
    expect(rendered).toContain('data-value="ifOperStatus">ifOperStatus</li>');
    expect(rendered).toContain('placeholder="type here to search"');
  });

  it('выбранное значение – в скрытом input, подпись – в видимом поле', () => {
    const withValue = renderFormHtml(
      itemLayout,
      { ...itemMockD1c, 'valuemap.name': 'ifOperStatus' },
      D1C,
    );
    expect(withValue).toMatch(
      /<input type="hidden" name="valuemap\.name" value="ifOperStatus" \/>/,
    );
    expect(withValue).toMatch(/<input type="text"[^>]*id="valuemap"[^>]*value="ifOperStatus"/);
    expect(withValue).toContain('data-value="ifOperStatus" aria-selected="true"');
  });

  it('master item виден у Dependent, опции items, ширина standard', () => {
    expect(rendered).toContain('data-option-source="items"');
    expect(rendered).toMatch(/<div class="multiselect zbx-width-standard"/);
    expect(rendered).toContain('value="vm.memory.size[pavailable]"');
    const passive = renderFormHtml(itemLayout, { ...itemMockD1c, type: 'ZABBIX_PASSIVE' }, D1C);
    expect(passive).not.toContain('data-option-source="items"');
  });

  it('вид-перечисление (inventory-fields) остаётся нативным select', () => {
    expect(rendered).toMatch(/<select id="inventory_link"[^>]*>/);
  });

  it('подпись и опции экранируются', () => {
    const layout: FormLayout = {
      kind: 'item',
      tabs: [
        {
          id: 't',
          label: 'T',
          sections: [
            {
              id: 's',
              label: null,
              rows: [
                {
                  id: 'master_item',
                  label: 'Master "item"',
                  path: 'master_item.key',
                  control: 'select',
                  visibleIf: { field: 'type', in: ['DEPENDENT'] },
                  optionSource: { kind: 'items' },
                },
              ],
            },
          ],
        },
      ],
    };
    const html = renderFormHtml(
      layout,
      { 'type': 'DEPENDENT', 'master_item.key': 'a"b&c' },
      { ...V82, options: { master_item: [{ value: 'a"b&c', label: '<img src=x>' }] } },
    );
    expect(html).not.toContain('<img src=x>');
    expect(html).toContain('&lt;img src=x&gt;');
    expect(html).toContain('value="a&quot;b&amp;c"');
  });

  it('multiselect без опций – пустой список', () => {
    const html = renderFormHtml(itemLayout, itemMock, V82);
    expect(html).toMatch(/<ul class="multiselect-available multiselect-suggest"[^>]*hidden><\/ul>/);
  });
});

describe('D1c: шаги препроцессинга – строки, раскрывающиеся на месте', () => {
  const rendered = renderFormHtml(itemLayout, itemMockD1c, D1C);

  it('список ul.preprocessing-list вместо таблицы', () => {
    expect(rendered).toContain('<ul id="preprocessing" class="preprocessing-list list-numbered"');
    expect(rendered).toContain('data-field-type="set" data-field-name="preprocessing"');
    expect(rendered.match(/class="preprocessing-list-item"/g)).toHaveLength(2);
    expect(rendered).not.toContain('data-field-name="preprocessing"><colgroup>');
  });

  it('карточка шага: drag, step-name, step-parameters, step-on-fail, step-action', () => {
    const step = rendered.slice(
      rendered.indexOf('<li class="preprocessing-list-item"'),
      rendered.indexOf('</li>', rendered.indexOf('on-fail-options')) + 5,
    );
    expect(step).toContain('<div class="drag-icon"></div>');
    expect(step).toContain('<div class="list-numbered-item step-name">');
    expect(step).toContain('<div class="step-parameters">');
    expect(step).toContain('<div class="step-on-fail">');
    expect(step).toContain('<div class="step-action">');
    expect(step).toContain('<div class="on-fail-options">');
    expect(step).toContain('>Custom on fail</label>');
    // Параметры шага JAVASCRIPT – поле-превью с кнопкой Edit (окно редактора).
    expect(step).toContain('<div class="multilineinput-control">');
    expect(step).toContain('>return (100-value);</textarea>');
  });

  it('Custom on fail раскрыт, если error_handler != ORIGINAL_ERROR', () => {
    // У JavaScript (шаг 0) «Custom on fail» нет вообще – схема 8.2.
    expect(rendered).not.toContain('id="preprocessing_0_on_fail"');
    const plain = renderFormHtml(
      itemLayout,
      { ...itemMock, preprocessing: [{ type: 'MULTIPLIER', parameters: ['2'] }] },
      V82,
    );
    expect(plain).toMatch(/id="preprocessing_0_on_fail"[^>]*\/><label/);
    expect(plain).not.toMatch(/id="preprocessing_0_on_fail"[^>]*checked/);
    expect(rendered).toMatch(/id="preprocessing_1_on_fail"[^>]*checked="checked"/);
    // label «Custom on fail» указывает на select error_handler (id как в Zabbix).
    expect(rendered).toContain('id="preprocessing-1-error-handler"');
    expect(rendered).toContain('for="preprocessing-1-error-handler"');
    expect(rendered).toContain('value="No &quot;connector&quot; processes started.');
  });

  it('Remove в каждом шаге, Add в подвале, кнопок Test нет', () => {
    const list = rendered.slice(
      rendered.indexOf('<ul id="preprocessing"'),
      rendered.indexOf('</ul>', rendered.indexOf('preprocessing-list-foot')),
    );
    expect(list.match(/class="btn-link element-table-remove">Remove</g)).toHaveLength(2);
    expect(list).toContain(
      '<li class="preprocessing-list-foot"><div class="step-action"><button type="button" class="btn-link element-table-add">Add</button>',
    );
    expect(list).not.toContain('preprocessing-step-test');
    expect(rendered).not.toContain('>Test<');
    expect(rendered).not.toContain('Test all steps');
  });

  it('0 шагов: Add активен (иначе первый шаг не добавить), шапки нет', () => {
    const empty = renderFormHtml(itemLayout, itemMock, V82);
    expect(empty).not.toContain('preprocessing-list-head');
    expect(empty).toContain(
      '<button type="button" class="btn-link element-table-add">Add</button>',
    );
    expect(empty).not.toMatch(/element-table-add"[^>]*disabled/);
    expect(empty).not.toContain('preprocessing-list-item');
  });

  it('> 0 шагов: шапки с текстом нет, у чекбокса своя подпись, Add активен', () => {
    expect(rendered).not.toContain('preprocessing-list-head');
    expect(rendered).not.toContain('<span class="step-name">Name</span>');
    expect(rendered).toContain('Custom on fail</label>');
    expect(rendered).not.toMatch(/element-table-add"[^>]*disabled/);
  });
});

describe('D1c: вложенные колонки и раскрывающиеся строки (карточки overrides)', () => {
  const layout: FormLayout = {
    kind: 'discovery-rule',
    tabs: [
      {
        id: 'overrides-tab',
        label: 'Overrides',
        sections: [
          {
            id: 'overrides',
            label: null,
            rows: [
              {
                id: 'overrides',
                label: 'Overrides',
                path: 'overrides',
                control: 'table',
                columns: [
                  { label: 'Name', path: 'name', control: 'text' },
                  { label: 'Stop processing', path: 'stop', control: 'checkbox' },
                  {
                    label: 'Filters',
                    path: 'filter.conditions',
                    columns: [
                      { label: 'Macro', path: 'macro', control: 'text' },
                      {
                        label: 'Operator',
                        path: 'operator',
                        control: 'select',
                        options: [{ value: 'MATCHES', label: 'matches' }],
                      },
                      { label: 'Value', path: 'value', control: 'text' },
                    ],
                  },
                  {
                    label: 'Operations',
                    path: 'operations',
                    columns: [
                      { label: 'Object', path: 'operationobject', control: 'text' },
                      { label: 'Value', path: 'value', control: 'text' },
                    ],
                  },
                ],
              },
            ],
          },
        ],
      },
    ],
  };
  const values: Record<string, FormValue> = {
    overrides: [
      {
        name: 'Override 1',
        stop: 'YES',
        filter: {
          conditions: [{ macro: '{#IFNAME}', operator: 'MATCHES', value: 'eth.*' }],
        },
        operations: [{ operationobject: 'item', value: 'ifInErrors' }],
      },
    ],
  };
  const rendered = renderFormHtml(layout, values, V82);

  it('строка-сводка: группы колонок пустые ячейки + кнопка раскрытия', () => {
    expect(rendered).not.toContain('<th>Filters</th>');
    expect(rendered).toMatch(
      /<button type="button" class="btn-icon icon-pencil" aria-expanded="false" aria-controls="details-overrides-0" data-expand-target="details-overrides-0"/,
    );
    expect(rendered).toContain('>Override 1</textarea>');
  });

  it('детализация скрыта и содержит вложенные таблицы условий и операций', () => {
    expect(rendered).toContain('<tr class="form_row-details" id="details-overrides-0" hidden>');
    expect(rendered).toContain(
      '<div class="nested-table-block"><div class="nested-table-label">Filters</div>',
    );
    expect(rendered).toContain('data-field-name="filter.conditions"');
    expect(rendered).toContain('>{#IFNAME}</textarea>');
    expect(rendered).toMatch(/<option value="MATCHES" selected="selected">matches<\/option>/);
    expect(rendered).toContain('<div class="nested-table-label">Operations</div>');
    expect(rendered).toContain('>ifInErrors</textarea>');
  });

  it('вложенная строка: Remove и Add', () => {
    expect(rendered).toContain('data-field-name="operations"');
    expect(rendered.match(/element-table-remove/g)).toHaveLength(3);
    expect(rendered.match(/element-table-add/g)).toHaveLength(3);
  });

  it('таблица без вложенных колонок – без детализации (обратная совместимость D1b)', () => {
    const html = renderFormHtml(itemLayout, itemMock, V82);
    expect(html).not.toContain('form_row-details');
    expect(html).not.toContain('data-expand-target');
  });
});

describe('D1c: модальных окон нет', () => {
  it('в отрисованной форме нет dialog/showModal/overlay', () => {
    for (const html of [
      renderFormHtml(itemLayout, itemMock, V82),
      renderFormHtml(itemLayout, itemMockD1c, D1C),
    ]) {
      expect(html).not.toContain('<dialog');
      expect(html).not.toContain('showModal');
      expect(html).not.toContain('overlay-dialogue');
      expect(html).not.toContain('modal-popup');
    }
  });
});
