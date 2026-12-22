/**
 * Раскладка формы Trigger (карточка F1, сессия trigger): только данные.
 *
 * Порядок строк – ровно как в PHP-форме `ui/app/views/trigger.edit.php`
 * (партиалы `trigger.edit.trigger.tab.php`, `configuration.tags.tab.php`,
 * `trigger.edit.dependencies.tab.php`, коммит `zabbix.lock`). Пути – в схеме
 * 8.2 (`schemas/8.2.json`, ветка `hosts.host.items.item.triggers.trigger`);
 * видимость – из условий формы Zabbix (recovery_mode, correlation_mode) и
 * условий `if` схемы; подписи и ширины – как в Zabbix (tiny/small → small,
 * big → full).
 *
 * Строки, которых нет в файле шаблона (Parent triggers, Discovered by,
 * Create enabled/Enabled, кнопки), перечислены в `docs/forms/trigger.md`;
 * здесь их нет. Один `path` может стоять в нескольких строках — показывает
 * строго одна (см. `visibleIf`).
 */
import type {
  FormLayout,
  FormOption,
  FormRow,
  FormTab,
  TableColumn,
  VisibleCondition,
} from '../../../docs/contracts/view';

const RECOVERY_MODE_OPTIONS: FormOption[] = [
  { value: 'EXPRESSION', label: 'Expression' },
  { value: 'RECOVERY_EXPRESSION', label: 'Recovery expression' },
  { value: 'NONE', label: 'None' },
];

const CORRELATION_MODE_OPTIONS: FormOption[] = [
  { value: 'DISABLED', label: 'All problems' },
  { value: 'TAG_VALUE', label: 'All problems if tag values match' },
];

const TYPE_OPTIONS: FormOption[] = [
  { value: 'SINGLE', label: 'Single' },
  { value: 'MULTIPLE', label: 'Multiple' },
];

const PRIORITY_OPTIONS: FormOption[] = [
  { value: 'NOT_CLASSIFIED', label: 'Not classified' },
  { value: 'INFO', label: 'Information' },
  { value: 'WARNING', label: 'Warning' },
  { value: 'AVERAGE', label: 'Average' },
  { value: 'HIGH', label: 'High' },
  { value: 'DISASTER', label: 'Disaster' },
];

const STATUS_OPTIONS: FormOption[] = [
  { value: 'ENABLED', label: 'Enabled' },
  { value: 'DISABLED', label: 'Disabled' },
];

const recoveryExpressionVisible: VisibleCondition = {
  field: 'recovery_mode',
  in: ['RECOVERY_EXPRESSION'],
};

const correlationTagVisible: VisibleCondition = {
  field: 'correlation_mode',
  eq: 'TAG_VALUE',
};

const pairColumns: TableColumn[] = [
  { label: 'Name', path: 'tag', control: 'text', required: true },
  { label: 'Value', path: 'value', control: 'text' },
];

const triggerTabRows: FormRow[] = [
  {
    id: 'name',
    label: 'Name',
    path: 'name',
    control: 'text',
    width: 'standard',
    required: true,
    since: '5.0',
  },
  {
    id: 'event_name',
    label: 'Event name',
    path: 'event_name',
    control: 'text',
    width: 'standard',
    since: '5.2',
  },
  {
    id: 'opdata',
    label: 'Operational data',
    path: 'opdata',
    control: 'text',
    width: 'standard',
    since: '5.0',
  },
  {
    id: 'priority',
    label: 'Severity',
    path: 'priority',
    control: 'radio',
    width: 'standard',
    since: '5.0',
    options: PRIORITY_OPTIONS,
  },
  {
    id: 'expression',
    label: 'Expression',
    path: 'expression',
    control: 'textarea',
    width: 'standard',
    required: true,
    since: '5.0',
  },
  {
    id: 'recovery_mode',
    label: 'OK event generation',
    path: 'recovery_mode',
    control: 'select',
    defaultValue: 'EXPRESSION',
    width: 'standard',
    since: '5.0',
    options: RECOVERY_MODE_OPTIONS,
  },
  {
    id: 'recovery_expression',
    label: 'Recovery expression',
    path: 'recovery_expression',
    control: 'textarea',
    width: 'standard',
    required: true,
    visibleIf: recoveryExpressionVisible,
    since: '5.0',
  },
  {
    id: 'type',
    label: 'PROBLEM event generation mode',
    path: 'type',
    control: 'select',
    width: 'standard',
    since: '5.0',
    options: TYPE_OPTIONS,
  },
  {
    id: 'correlation_mode',
    label: 'OK event closes',
    path: 'correlation_mode',
    control: 'select',
    defaultValue: 'DISABLED',
    width: 'standard',
    since: '5.0',
    options: CORRELATION_MODE_OPTIONS,
  },
  {
    id: 'correlation_tag',
    label: 'Tag for matching',
    path: 'correlation_tag',
    control: 'text',
    width: 'standard',
    required: true,
    visibleIf: correlationTagVisible,
    since: '5.0',
  },
  {
    id: 'manual_close',
    label: 'Allow manual close',
    path: 'manual_close',
    control: 'checkbox',
    since: '5.0',
    checkedValue: 'YES',
    uncheckedValue: 'NO',
  },
  {
    id: 'url_name',
    label: 'Menu entry name',
    path: 'url_name',
    control: 'text',
    width: 'standard',
    since: '6.4',
  },
  {
    id: 'url',
    label: 'Menu entry URL',
    path: 'url',
    control: 'text',
    width: 'standard',
    since: '5.0',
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
    id: 'status',
    label: 'Enabled',
    path: 'status',
    control: 'checkbox',
    since: '5.0',
    checkedValue: 'ENABLED',
    uncheckedValue: 'DISABLED',
    defaultValue: 'ENABLED',
  },
];

const triggerPrototypeTabRows: FormRow[] = [
  // PHP: при parent_discoveryid подпись status – «Create enabled» (иная строка
  // чем у обычного триггера), плюс строка «Discover».
  ...triggerTabRows.map((row) =>
    row.id === 'status' ? { ...row, label: 'Create enabled' } : { ...row },
  ),
  {
    id: 'discover',
    label: 'Discover',
    path: 'discover',
    control: 'checkbox',
    since: '5.0',
    checkedValue: 'DISCOVER',
    uncheckedValue: 'NO_DISCOVER',
    defaultValue: 'DISCOVER',
  },
];

const tagsTabRows: FormRow[] = [
  {
    id: 'tags',
    label: 'Tags',
    path: 'tags',
    control: 'table',
    width: 'full',
    since: '5.4',
    columns: pairColumns,
  },
];

const dependenciesTabRows: FormRow[] = [
  {
    id: 'dependencies',
    label: 'Dependencies',
    path: 'dependencies',
    control: 'table',
    width: 'full',
    since: '5.0',
    columns: [
      { label: 'Name', path: 'name', control: 'text', required: true },
      { label: 'Expression', path: 'expression', control: 'text', required: true },
      { label: 'Recovery expression', path: 'recovery_expression', control: 'text' },
    ],
  },
];

const triggerTabs: FormTab[] = [
  {
    id: 'trigger-tab',
    label: 'Trigger',
    sections: [{ id: 'trigger', label: null, rows: triggerTabRows }],
  },
  { id: 'tags-tab', label: 'Tags', sections: [{ id: 'tags', label: null, rows: tagsTabRows }] },
  {
    id: 'dependencies-tab',
    label: 'Dependencies',
    sections: [{ id: 'dependencies', label: null, rows: dependenciesTabRows }],
  },
];

export const triggerLayout: FormLayout = {
  kind: 'trigger',
  tabs: triggerTabs,
};

export const triggerPrototypeLayout: FormLayout = {
  kind: 'trigger-prototype',
  tabs: [
    {
      id: 'trigger-prototype-tab',
      label: 'Trigger prototype',
      sections: [{ id: 'trigger', label: null, rows: triggerPrototypeTabRows }],
    },
    { id: 'tags-tab', label: 'Tags', sections: [{ id: 'tags', label: null, rows: tagsTabRows }] },
    {
      id: 'dependencies-tab',
      label: 'Dependencies',
      sections: [{ id: 'dependencies', label: null, rows: dependenciesTabRows }],
    },
  ],
};
