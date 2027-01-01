import { describe, expect, it } from 'vitest';
import type { FormValue } from '../../src/contracts/view';
import { addRow, moveRow, recordAt, removeRow, setCell } from '../../src/core/form/tableEdit';
import { layoutRows } from '../../src/core/form/locate';
import { layoutForKind } from '../../src/core/form/layouts';
import { isChecked } from '../../src/webview/form/render';

const top = { top: 'tags', steps: [] };

describe('tableEdit', () => {
  it('addRow добавляет заготовку и не мутирует вход', () => {
    const values: Record<string, FormValue> = { tags: [{ tag: 'a' }] };
    expect(addRow(values, top, { tag: '' })).toEqual([{ tag: 'a' }, { tag: '' }]);
    expect(values.tags).toEqual([{ tag: 'a' }]);
  });

  it('addRow в отсутствующую таблицу создаёт массив', () => {
    expect(addRow({}, top)).toEqual([{}]);
  });

  it('removeRow удаляет по индексу', () => {
    expect(removeRow({ tags: [{ tag: 'a' }, { tag: 'b' }] }, top, 0)).toEqual([{ tag: 'b' }]);
  });

  it('setCell: пустое значение необязательной колонки удаляет ключ', () => {
    expect(setCell({ tags: [{ tag: 'a', value: '1' }] }, top, 0, 'value', '')).toEqual([
      { tag: 'a' },
    ]);
  });

  it('setCell: keepEmpty сохраняет пустую строку обязательной колонки', () => {
    expect(setCell({ tags: [{ tag: 'a' }] }, top, 0, 'tag', '', true)).toEqual([{ tag: '' }]);
  });

  it('setCell: список из одного значения остаётся списком, из нескольких не трогается', () => {
    const one = setCell(
      { p: [{ parameters: ['1'] }] },
      { top: 'p', steps: [] },
      0,
      'parameters',
      '2',
    );
    expect(one).toEqual([{ parameters: ['2'] }]);
    const many = setCell(
      { p: [{ parameters: ['1', '2'] }] },
      { top: 'p', steps: [] },
      0,
      'parameters',
      'x',
    );
    expect(many).toEqual([{ parameters: ['1', '2'] }]);
  });

  it('вложенные таблицы: add/remove/setCell внутри записи по точечному пути', () => {
    const values: Record<string, FormValue> = {
      valuemaps: [{ name: 'vm', mappings: [{ value: '1', newvalue: 'up' }] }],
    };
    const loc = { top: 'valuemaps', steps: [{ index: 0, field: 'mappings' }] };
    expect(addRow(values, loc, { value: '' })).toEqual([
      { name: 'vm', mappings: [{ value: '1', newvalue: 'up' }, { value: '' }] },
    ]);
    expect(setCell(values, loc, 0, 'newvalue', 'down')).toEqual([
      { name: 'vm', mappings: [{ value: '1', newvalue: 'down' }] },
    ]);
    expect(removeRow(values, loc, 0)).toEqual([{ name: 'vm', mappings: [] }]);
    expect(recordAt(values, loc, 0)).toEqual({ value: '1', newvalue: 'up' });
  });

  it('вложенная таблица по вложенному пути (filter.conditions)', () => {
    const values: Record<string, FormValue> = { overrides: [{ filter: { conditions: [] } }] };
    const loc = { top: 'overrides', steps: [{ index: 0, field: 'filter.conditions' }] };
    expect(addRow(values, loc, { macro: '' })).toEqual([
      { filter: { conditions: [{ macro: '' }] } },
    ]);
  });
});

describe('moveRow', () => {
  const rows = { tags: [{ tag: 'a' }, { tag: 'b' }, { tag: 'c' }] };
  const order = (v: FormValue[]): string => v.map((r) => (r as { tag: string }).tag).join('');

  it('вниз: a перед c → bac', () => expect(order(moveRow(rows, top, 0, 2))).toBe('bac'));
  it('вниз в конец → bca', () => expect(order(moveRow(rows, top, 0, 3))).toBe('bca'));
  it('вверх: c перед a → cab', () => expect(order(moveRow(rows, top, 2, 0))).toBe('cab'));
  it('на месте (перед собой и после себя) – без изменений', () => {
    expect(order(moveRow(rows, top, 1, 1))).toBe('abc');
    expect(order(moveRow(rows, top, 1, 2))).toBe('abc');
  });
  it('вложенная таблица', () => {
    const v: Record<string, FormValue> = { vm: [{ mappings: [{ value: '1' }, { value: '2' }] }] };
    const loc = { top: 'vm', steps: [{ index: 0, field: 'mappings' }] };
    expect(moveRow(v, loc, 1, 0)).toEqual([{ mappings: [{ value: '2' }, { value: '1' }] }]);
  });
});

describe('раскладки: опции и значения по умолчанию', () => {
  it('у всех колонок-select таблиц есть варианты', () => {
    const missing: string[] = [];
    const walk = (
      cols: {
        path: string | null;
        control?: string;
        options?: unknown[];
        optionSource?: unknown;
        columns?: any[];
      }[],
      at: string,
    ): void => {
      for (const c of cols) {
        if (c.control === 'select' && c.options === undefined && c.optionSource === undefined)
          missing.push(`${at}.${c.path}`);
        if (c.columns) walk(c.columns, `${at}.${c.path}`);
      }
    };
    for (const kind of [
      'template',
      'item',
      'item-prototype',
      'trigger',
      'trigger-prototype',
      'discovery-rule',
      'discovery-prototype',
      'host-prototype',
    ] as const) {
      for (const row of layoutRows(layoutForKind(kind)!))
        if (row.columns) walk(row.columns, `${kind}.${row.id}`);
    }
    expect(missing).toEqual([]);
  });

  it('isChecked: нет ключа status – включено; DISABLED – выключено', () => {
    const row = layoutRows(layoutForKind('item')!).find((r) => r.id === 'status')!;
    expect(isChecked(row, undefined)).toBe(true);
    expect(isChecked(row, 'ENABLED')).toBe(true);
    expect(isChecked(row, 'DISABLED')).toBe(false);
  });

  it('isChecked: поле без defaultValue при отсутствии ключа выключено', () => {
    const row = layoutRows(layoutForKind('item')!).find((r) => r.id === 'verify_peer')!;
    expect(isChecked(row, undefined)).toBe(false);
  });
});
