/** Формы глобальных value maps (Zabbix 5.0/5.2). */
import type { FormLayout, FormRow, TableColumn } from '../../../docs/contracts/view';

const name: TableColumn = { label: 'Name', path: 'name', control: 'text', required: true };
const mappings: TableColumn = {
  label: 'Mappings',
  path: 'mappings',
  control: 'table',
  columns: [
    { label: 'Value', path: 'value', control: 'text' },
    { label: 'Mapped To', path: 'newvalue', control: 'text' },
  ],
};

const layout = (kind: 'valuemap' | 'valuemaps', label: string, rows: FormRow[]): FormLayout => ({
  kind,
  tabs: [{ id: `${kind}-tab`, label, sections: [{ id: kind, label: null, rows }] }],
});

export const valuemapLayout = layout('valuemap', 'Value map', [
  { id: 'name', label: 'Name', path: 'name', control: 'text', required: true, width: 'standard' },
  { ...mappings, id: 'mappings', width: 'full' } as FormRow,
]);

export const valuemapsLayout = layout('valuemaps', 'Value maps', [
  {
    id: 'valuemaps',
    label: 'Value maps',
    path: 'valuemaps',
    control: 'table',
    width: 'full',
    columns: [name, mappings],
  },
]);
