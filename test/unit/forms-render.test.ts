/**
 * Юнит-тесты рендерера формы (`src/webview/form/render.ts`).
 *
 * Видимость матрицы уже покрыта `forms-item.test.ts` (раскладка); здесь –
 * отрисовка: экранирование, `since`/версия, состояние контролов, таблицы,
 * `optionSource`-select'ы и колонки с `visibleIf`.
 */
import { describe, expect, it } from 'vitest';
import type { FormLayout, FormValue } from '../../src/contracts/view';
import { itemLayout } from '../../src/core/forms/item.layout';
import { renderFormHtml } from '../../src/webview/form/render';

const V82 = { version: '8.2' };

const visibleLabels = (html: string): string[] =>
  [...html.matchAll(/<label(?:[^>]*)>([^<]*)<\/label>/g)]
    .map((m) => m[1])
    .filter((text) => text.length > 0);

describe('renderFormHtml: экранирование', () => {
  it('значение и подпись не ломают разметку', () => {
    const html = renderFormHtml(
      itemLayout,
      { name: '<img src=x onerror="alert(1)">', type: 'ZABBIX_PASSIVE', key: "a'b&c" },
      V82,
    );
    expect(html).not.toContain('<img src=x');
    expect(html).toContain('&lt;img src=x onerror=&quot;alert(1)&quot;&gt;');
    expect(html).toContain('a&#39;b&amp;c');
  });
});

describe('renderFormHtml: версия файла (since)', () => {
  const tabsFor = (version: string): string => renderFormHtml(itemLayout, {}, { version });

  it('строки since 5.4 скрыты в версии 5.0', () => {
    expect(tabsFor('5.0')).not.toContain('data-field-name="tags"');
  });

  it('строки since 5.4 видны в версии 5.4 и старше', () => {
    expect(tabsFor('5.4')).toContain('data-field-name="tags"');
    expect(tabsFor('8.2')).toContain('data-field-name="tags"');
  });

  it('без версии строки не скрываются', () => {
    expect(renderFormHtml(itemLayout, {})).toContain('data-field-name="tags"');
  });
});

describe('renderFormHtml: условная видимость', () => {
  const withType = (type: string, extra: Record<string, FormValue> = {}): string =>
    renderFormHtml(itemLayout, { type, ...extra }, V82);

  it('URL только у HTTP agent', () => {
    expect(withType('HTTP_AGENT')).toContain('>URL</label>');
    expect(withType('ZABBIX_PASSIVE')).not.toContain('>URL</label>');
  });

  it('на path params видна ровно одна строка', () => {
    const calculated = withType('CALCULATED');
    expect(calculated).toContain('>Formula</label>');
    expect(calculated).not.toContain('>Script</label>');
    expect(calculated).not.toContain('>Executed script</label>');
    const ssh = withType('SSH', { authtype: 'PUBLIC_KEY' });
    expect(ssh).toContain('>Executed script</label>');
    expect(ssh).not.toContain('>Formula</label>');
  });

  it('SSH + public key: ключи и passphrase видны, password скрыт', () => {
    const ssh = withType('SSH', { authtype: 'PUBLIC_KEY' });
    expect(ssh).toContain('>Key passphrase</label>');
    expect(ssh).toContain('>Public key file</label>');
    expect(ssh).toContain('>Private key file</label>');
    expect(visibleLabels(ssh).filter((l) => l === 'Password')).toHaveLength(0);
  });

  it('username/password не пересекаются между HTTP и SSH', () => {
    const http = withType('HTTP_AGENT', { authtype: 'BASIC' });
    const httpLabels = visibleLabels(http);
    expect(httpLabels.filter((l) => l === 'User name')).toHaveLength(1);
    expect(httpLabels.filter((l) => l === 'Password')).toHaveLength(1);
    const ssh = withType('SSH', { authtype: 'PASSWORD' });
    expect(visibleLabels(ssh).filter((l) => l === 'User name')).toHaveLength(1);
    expect(visibleLabels(ssh).filter((l) => l === 'Password')).toHaveLength(1);
  });
});

describe('renderFormHtml: состояние контролов', () => {
  it('звёздочка у обязательных и не у необязательных', () => {
    const html = renderFormHtml(itemLayout, { name: 'x', type: 'ZABBIX_PASSIVE', key: 'k' }, V82);
    expect(html).toContain('<label for="name" class="form-label-asterisk">Name</label>');
    expect(html).toContain('<label for="key" class="form-label-asterisk">Key</label>');
    expect(html).toContain('<label for="value_type">Type of information</label>');
  });

  it('чекбокс включён по checkedValue', () => {
    const on = renderFormHtml(itemLayout, { status: 'ENABLED' }, V82);
    expect(on).toContain('id="status" name="status" class="checkbox-radio"');
    expect(on).toMatch(/id="status"[^>]*checked="checked"/);
    const off = renderFormHtml(itemLayout, { status: 'DISABLED' }, V82);
    expect(off).not.toMatch(/id="status"[^>]*checked/);
  });

  it('радиокнопка выбрана по значению', () => {
    const html = renderFormHtml(itemLayout, { type: 'HTTP_AGENT', post_type: 'JSON' }, V82);
    expect(html).toMatch(/value="JSON" checked="checked"/);
    expect(html).toMatch(/value="RAW" \/>/);
    expect(html).not.toMatch(/value="RAW"[^>]*checked/);
  });

  it('select выбирает опцию по значению', () => {
    const html = renderFormHtml(
      itemLayout,
      { type: 'ZABBIX_PASSIVE', value_type: 'UNSIGNED' },
      V82,
    );
    expect(html).toMatch(
      /<option value="ZABBIX_PASSIVE" selected="selected">Zabbix agent<\/option>/,
    );
    expect(html).toMatch(/<option value="UNSIGNED" selected="selected">Numeric \(unsigned\)/);
  });
});

describe('renderFormHtml: optionSource', () => {
  // Строки с optionSource-видами объектов (items, valuemaps, …) рисуются
  // multiselect'ом с поиском – см. forms-d1c.test.ts; здесь – нативные select
  // для видов-перечислений (inventory-fields и т.п.).
  it('select без разрешённых опций пуст', () => {
    const html = renderFormHtml(itemLayout, { value_type: 'UNSIGNED' }, V82);
    expect(html).toMatch(/<select id="inventory_link"[^>]*><\/select>/);
  });

  it('разрешённые опции попадают в select и выбор marked', () => {
    const html = renderFormHtml(
      itemLayout,
      { value_type: 'UNSIGNED', inventory_link: 4 },
      { ...V82, options: { inventory_link: [{ value: '4', label: 'Alias' }] } },
    );
    expect(html).toMatch(/<option value="4" selected="selected">Alias<\/option>/);
  });
});

describe('renderFormHtml: таблицы', () => {
  it('строки, Remove в каждой строке и Add', () => {
    const html = renderFormHtml(
      itemLayout,
      {
        tags: [
          { tag: 'a', value: 'b' },
          { tag: 'c', value: '' },
        ],
      },
      V82,
    );
    expect(html).toContain('data-field-name="tags"');
    expect(html.match(/class="form_row"/g)).toHaveLength(2);
    expect(html.match(/element-table-remove/g)).toHaveLength(2);
    expect(html).toContain('element-table-add');
    expect(html).toContain('value="a"');
    expect(html).toContain('value="c"');
  });

  it('пустая таблица: заголовок, пустая строка для ввода и Add', () => {
    const html = renderFormHtml(itemLayout, { tags: [] }, V82);
    expect(html).toContain('<th>Name</th>');
    expect(html).toContain('element-table-add');
    expect(html).toContain('class="form_row" data-blank=""');
  });

  it('колонка с visibleIf скрыта в строке (EXISTS без value)', () => {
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
                  id: 'conditions',
                  label: 'Conditions',
                  path: 'query.filter.conditions',
                  control: 'table',
                  columns: [
                    { label: 'Operator', path: 'operator', control: 'select' },
                    {
                      label: 'Value',
                      path: 'value',
                      control: 'text',
                      visibleIf: { field: 'operator', notIn: ['EXISTS'] },
                    },
                  ],
                },
              ],
            },
          ],
        },
      ],
    };
    const html = renderFormHtml(
      layout,
      {
        'query.filter.conditions': [
          { operator: 'EXISTS', value: 'secret' },
          { operator: 'EQUAL', value: 'x' },
        ],
      },
      V82,
    );
    expect(html).toContain('<td></td>');
    expect(html).toContain('>x</textarea>');
    expect(html).not.toContain('value="secret"');
  });

  it('select-колонка со статическими опциями', () => {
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
                  id: 'cols',
                  label: 'Columns',
                  path: 'query.columns',
                  control: 'table',
                  columns: [
                    {
                      label: 'Function',
                      path: 'function',
                      control: 'select',
                      options: [{ value: 'AVG', label: 'avg' }],
                    },
                  ],
                },
              ],
            },
          ],
        },
      ],
    };
    const html = renderFormHtml(layout, { 'query.columns': [{ function: 'AVG' }] }, V82);
    expect(html).toMatch(/<option value="AVG" selected="selected">avg<\/option>/);
  });
});

describe('renderFormHtml: вкладки', () => {
  it('вкладка активна первая, панели по aria-hidden', () => {
    const html = renderFormHtml(itemLayout, {}, V82);
    expect(html).toContain('<ul class="ui-tabs-nav" role="tablist">');
    expect(html).toContain('class="ui-tabs-tab ui-tabs-active"');
    expect(html.match(/class="ui-tabs-tab ui-tabs-active"/g)).toHaveLength(1);
    expect(html).toContain(
      'id="item-tab" class="ui-tabs-panel" role="tabpanel" aria-hidden="false"',
    );
    expect(html).toContain('aria-hidden="true"');
    expect(html).toContain('href="#tags-tab"');
    expect(html).toContain('href="#processing-tab"');
  });

  it('opts.activeTab делает активной выбранную вкладку (переживает перерисовку)', () => {
    const html = renderFormHtml(itemLayout, {}, { ...V82, activeTab: 'tags-tab' });
    expect(html.match(/class=\"ui-tabs-tab ui-tabs-active\"/g)).toHaveLength(1);
    expect(html).toContain(
      'id=\"tags-tab\" class=\"ui-tabs-panel\" role=\"tabpanel\" aria-hidden=\"false\"',
    );
    expect(html).toContain(
      'id=\"item-tab\" class=\"ui-tabs-panel\" role=\"tabpanel\" aria-hidden=\"true\"',
    );
    expect(html).toContain('data-tab=\"tags-tab\"');
  });

  it('неизвестная activeTab – активна первая вкладка', () => {
    const html = renderFormHtml(itemLayout, {}, { ...V82, activeTab: 'nope' });
    expect(html).toContain(
      'id=\"item-tab\" class=\"ui-tabs-panel\" role=\"tabpanel\" aria-hidden=\"false\"',
    );
  });

  it('строка без path – только подпись', () => {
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
                { id: 'latest', label: 'Latest data', path: null, control: 'text' },
                { id: 'name', label: 'Name', path: 'name', control: 'text' },
              ],
            },
          ],
        },
      ],
    };
    const html = renderFormHtml(layout, {}, V82);
    expect(html).toContain('<label>Latest data</label>');
    expect(html).toContain('<label for="name">Name</label>');
  });
});
