/**
 * Раскладка формы Template: только данные.
 *
 * Порядок строк – ровно как в PHP-форме `ui/app/views/template.edit.php`
 * (партиалы `configuration.tags.tab.php`, `hostmacros.list.html.php`,
 * `configuration.valuemap.php`, коммит `zabbix.lock`). Пути – в схеме 8.2
 * (`schemas/8.2.json`, ветка templates→template), относительные корня объекта
 * шаблона: PHP `template_name` – ключ `template`, PHP `visiblename` – ключ
 * `name`. Подписи и ширины – как в Zabbix (tiny/small → small, big → full).
 * Строки, которых нет в файле шаблона (items, discovery_rules, httptests,
 * dashboards, vendor, wizard_ready, readme, uuid), перечислены в
 * `test/reference/forms/template.md`; здесь их нет.
 */
import type { FormLayout, FormOption, FormRow, TableColumn } from '../../contracts/view';

/** `macros.type` (схема: TEXT/SECRET_TEXT, с 6.0 – VAULT); по умолчанию TEXT. */
const MACRO_TYPE_OPTIONS: FormOption[] = [
  { value: 'TEXT', label: 'Text' },
  { value: 'SECRET_TEXT', label: 'Secret text' },
  { value: 'VAULT', label: 'Vault secret' },
];

/** `valuemaps.mappings.type` (схема 5.0–8.2); по умолчанию EQUAL. */
const MAPPING_TYPE_OPTIONS: FormOption[] = [
  { value: 'EQUAL', label: 'equals' },
  { value: 'GREATER_OR_EQUAL', label: 'is greater than or equals' },
  { value: 'LESS_OR_EQUAL', label: 'is less than or equals' },
  { value: 'IN_RANGE', label: 'in range' },
  { value: 'REGEXP', label: 'matches regular expression' },
  { value: 'DEFAULT', label: 'default' },
];

const templateTabRows: FormRow[] = [
  {
    id: 'template_name',
    label: 'Template name',
    path: 'template',
    control: 'text',
    width: 'standard',
    required: true,
    since: '5.0',
  },
  {
    id: 'visible_name',
    label: 'Visible name',
    path: 'name',
    control: 'text',
    width: 'standard',
    since: '5.0',
  },
  {
    id: 'linked_templates',
    label: 'Templates',
    path: 'templates',
    control: 'table',
    width: 'standard',
    since: '5.0',
    optionSource: { kind: 'templates' },
    columns: [{ label: 'Name', path: 'name', control: 'text' }],
  },
  {
    id: 'groups',
    label: 'Template groups',
    path: 'groups',
    control: 'table',
    width: 'standard',
    required: true,
    since: '5.0',
    columns: [{ label: 'Name', path: 'name', control: 'text' }],
  },
  {
    id: 'description',
    label: 'Description',
    path: 'description',
    control: 'textarea',
    width: 'standard',
    since: '5.0',
  },
  {
    id: 'vendor_name',
    label: 'Vendor',
    path: 'vendor.name',
    control: 'text',
    width: 'standard',
    since: '6.4',
  },
  {
    id: 'vendor_version',
    label: 'Vendor version',
    path: 'vendor.version',
    control: 'text',
    width: 'standard',
    since: '6.4',
  },
];

const tagsTabRows: FormRow[] = [
  {
    id: 'tags',
    label: 'Tags',
    path: 'tags',
    control: 'table',
    width: 'full',
    since: '5.0',
    columns: [
      { label: 'Name', path: 'tag', control: 'text', required: true },
      { label: 'Value', path: 'value', control: 'text' },
    ],
  },
];

const macrosTabRows: FormRow[] = [
  {
    id: 'macros',
    label: 'Template macros',
    path: 'macros',
    control: 'table',
    width: 'full',
    since: '5.0',
    columns: [
      { label: 'Macro', path: 'macro', control: 'text', required: true },
      { label: 'Type', path: 'type', control: 'select', options: MACRO_TYPE_OPTIONS },
      { label: 'Value', path: 'value', control: 'text' },
      { label: 'Description', path: 'description', control: 'text' },
    ],
  },
];

const valuemapTabRows: FormRow[] = [
  {
    id: 'valuemaps',
    label: 'Value mapping',
    path: 'valuemaps',
    control: 'table',
    width: 'full',
    since: '5.0',
    columns: [
      { label: 'Name', path: 'name', control: 'text', required: true },
      {
        label: 'Mappings',
        path: 'mappings',
        control: 'table',
        columns: [
          {
            label: 'Type',
            path: 'type',
            control: 'select',
            options: MAPPING_TYPE_OPTIONS,
            since: '6.0',
          },
          { label: 'Value', path: 'value', control: 'text' },
          { label: 'Mapped To', path: 'newvalue', control: 'text' },
        ],
      },
    ],
  },
];

export const templateLayout: FormLayout = {
  kind: 'template',
  tabs: [
    {
      id: 'template-tab',
      label: 'Template',
      sections: [{ id: 'template', label: null, rows: templateTabRows }],
    },
    { id: 'tags-tab', label: 'Tags', sections: [{ id: 'tags', label: null, rows: tagsTabRows }] },
    {
      id: 'macros-tab',
      label: 'Macros',
      sections: [{ id: 'macros', label: null, rows: macrosTabRows }],
    },
    {
      id: 'valuemap-tab',
      label: 'Value mapping',
      sections: [{ id: 'valuemap', label: null, rows: valuemapTabRows }],
    },
  ],
};
