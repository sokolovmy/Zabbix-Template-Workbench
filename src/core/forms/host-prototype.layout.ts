/**
 * Раскладка формы Host prototype (карточка F1, сессия Y5): только данные.
 *
 * Порядок строк – ровно как в PHP-форме `ui/app/views/host.prototype.edit.php`
 * (коммит `zabbix.lock`). Пути – в схеме 8.2 (`schemas/8.2.json`, ветка
 * hosts→discovery_rules→host_prototypes→host_prototype); видимость – из условий
 * `if` схемы (`interfaces` при `custom_interfaces=YES`, детали SNMP при
 * `interfaces.type=SNMP` / `version` / `securitylevel`).
 *
 * Вкладки IPMI и Encryption формы содержат только поля родительского хоста
 * (`ipmi_*`, `tls_*` – readonly, из `parent_host`), которых нет в ветке схемы
 * host_prototype: в раскладку они не попадают (это были бы «в invented paths»),
 * они перечислены в `docs/forms/host-prototype.md` («Строки формы, которых нет
 * в схеме»). То же для `show_inherited_macros` (фильтр отображения) и runtime-
 * строк «Discovered by»/«Parent discovery rules»/«Monitored by»/proxy.
 */
import type {
  FormLayout,
  FormOption,
  FormRow,
  TableColumn,
  VisibleCondition,
} from '../../../docs/contracts/view';

const INTERFACE_TYPE_OPTIONS: FormOption[] = [
  { value: 'ZABBIX', label: 'Agent' },
  { value: 'SNMP', label: 'SNMP' },
  { value: 'IPMI', label: 'IPMI' },
  { value: 'JMX', label: 'JMX' },
];

const SNMP_VERSION_OPTIONS: FormOption[] = [
  { value: 'SNMPV1', label: 'SNMPv1' },
  { value: 'SNMPV2', label: 'SNMPv2' },
  { value: 'SNMPV3', label: 'SNMPv3' },
];

const SNMP_SECURITY_LEVEL_OPTIONS: FormOption[] = [
  { value: 'NOAUTHNOPRIV', label: 'noAuthNoPriv' },
  { value: 'AUTHNOPRIV', label: 'authNoPriv' },
  { value: 'AUTHPRIV', label: 'authPriv' },
];

const AUTH_PROTOCOL_OPTIONS: FormOption[] = [
  { value: 'MD5', label: 'MD5' },
  { value: 'SHA1', label: 'SHA1' },
  { value: 'SHA224', label: 'SHA224' },
  { value: 'SHA256', label: 'SHA256' },
  { value: 'SHA384', label: 'SHA384' },
  { value: 'SHA512', label: 'SHA512' },
];

const PRIV_PROTOCOL_OPTIONS: FormOption[] = [
  { value: 'DES', label: 'DES' },
  { value: 'AES128', label: 'AES128' },
  { value: 'AES192', label: 'AES192' },
  { value: 'AES256', label: 'AES256' },
  { value: 'AES192C', label: 'AES192C' },
  { value: 'AES256C', label: 'AES256C' },
];

const MACRO_TYPE_OPTIONS: FormOption[] = [
  { value: 'TEXT', label: 'Text' },
  { value: 'SECRET_TEXT', label: 'Secret text' },
  { value: 'VAULT', label: 'Vault' },
];

const INVENTORY_MODE_OPTIONS: FormOption[] = [
  { value: 'DISABLED', label: 'Disabled' },
  { value: 'MANUAL', label: 'Manual' },
  { value: 'AUTOMATIC', label: 'Automatic' },
];

const CUSTOM_INTERFACES_OPTIONS: FormOption[] = [
  { value: 'NO', label: 'Inherit' },
  { value: 'YES', label: 'Custom' },
];

const interfacesColumns: TableColumn[] = [
  {
    label: 'Default',
    path: 'default',
    control: 'radio',
    options: [
      { value: 'NO', label: 'No' },
      { value: 'YES', label: 'Yes' },
    ],
  },
  { label: 'Type', path: 'type', control: 'select', options: INTERFACE_TYPE_OPTIONS },
  {
    label: 'IP',
    path: 'useip',
    control: 'radio',
    options: [
      { value: 'YES', label: 'IP' },
      { value: 'NO', label: 'DNS' },
    ],
  },
  {
    label: 'IP address',
    path: 'ip',
    control: 'text',
    visibleIf: { field: 'interfaces.useip', eq: 'YES' },
  },
  {
    label: 'DNS name',
    path: 'dns',
    control: 'text',
    visibleIf: { field: 'interfaces.useip', ne: 'YES' },
  },
  { label: 'Port', path: 'port', control: 'text' },
  {
    label: 'Details',
    path: 'details',
    control: 'table',
    visibleIf: { field: 'interfaces.type', eq: 'SNMP' },
    columns: [
      { label: 'Version', path: 'version', control: 'select', options: SNMP_VERSION_OPTIONS },
      { label: 'Use bulk requests', path: 'bulk', control: 'checkbox' },
      {
        label: 'Community',
        path: 'community',
        control: 'text',
        visibleIf: { field: 'interfaces.details.version', in: ['SNMPV1', 'SNMPV2'] },
      },
      {
        label: 'Max repetitions',
        path: 'max_repetitions',
        control: 'number',
        visibleIf: { field: 'interfaces.details.version', in: ['SNMPV2', 'SNMPV3'] },
      },
      { label: 'Retries', path: 'retries', control: 'text' },
      {
        label: 'Context name',
        path: 'contextname',
        control: 'text',
        visibleIf: { field: 'interfaces.details.version', eq: 'SNMPV3' },
      },
      {
        label: 'Security name',
        path: 'securityname',
        control: 'text',
        visibleIf: { field: 'interfaces.details.version', eq: 'SNMPV3' },
      },
      {
        label: 'Security level',
        path: 'securitylevel',
        control: 'select',
        options: SNMP_SECURITY_LEVEL_OPTIONS,
        visibleIf: { field: 'interfaces.details.version', eq: 'SNMPV3' },
      },
      {
        label: 'Authentication protocol',
        path: 'authprotocol',
        control: 'select',
        options: AUTH_PROTOCOL_OPTIONS,
        visibleIf: {
          all: [
            { field: 'interfaces.details.version', eq: 'SNMPV3' },
            { field: 'interfaces.details.securitylevel', in: ['AUTHNOPRIV', 'AUTHPRIV'] },
          ],
        },
      },
      {
        label: 'Authentication passphrase',
        path: 'authpassphrase',
        control: 'text',
        visibleIf: {
          all: [
            { field: 'interfaces.details.version', eq: 'SNMPV3' },
            { field: 'interfaces.details.securitylevel', in: ['AUTHNOPRIV', 'AUTHPRIV'] },
          ],
        },
      },
      {
        label: 'Privacy protocol',
        path: 'privprotocol',
        control: 'select',
        options: PRIV_PROTOCOL_OPTIONS,
        visibleIf: {
          all: [
            { field: 'interfaces.details.version', eq: 'SNMPV3' },
            { field: 'interfaces.details.securitylevel', eq: 'AUTHPRIV' },
          ],
        },
      },
      {
        label: 'Privacy passphrase',
        path: 'privpassphrase',
        control: 'text',
        visibleIf: {
          all: [
            { field: 'interfaces.details.version', eq: 'SNMPV3' },
            { field: 'interfaces.details.securitylevel', eq: 'AUTHPRIV' },
          ],
        },
      },
    ],
  },
];

const hostTabRows: FormRow[] = [
  {
    id: 'host',
    label: 'Host name',
    path: 'host',
    control: 'text',
    width: 'standard',
    required: true,
    since: '5.0',
  },
  {
    id: 'name',
    label: 'Visible name',
    path: 'name',
    control: 'text',
    width: 'standard',
    since: '5.0',
  },
  {
    id: 'templates',
    label: 'Templates',
    path: 'templates',
    control: 'table',
    width: 'full',
    since: '5.0',
    columns: [{ label: 'Name', path: 'name', control: 'text', required: true }],
  },
  {
    id: 'group_links',
    label: 'Host groups',
    path: 'group_links',
    control: 'table',
    width: 'standard',
    required: true,
    since: '5.0',
    columns: [{ label: 'Name', path: 'group.name', control: 'text', required: true }],
  },
  {
    id: 'group_prototypes',
    label: 'Group prototypes',
    path: 'group_prototypes',
    control: 'table',
    width: 'standard',
    since: '5.0',
    columns: [{ label: 'Name', path: 'name', control: 'text', required: true }],
  },
  {
    id: 'custom_interfaces',
    label: 'Interfaces',
    path: 'custom_interfaces',
    control: 'radio',
    defaultValue: 'NO',
    width: 'standard',
    since: '5.2',
    options: CUSTOM_INTERFACES_OPTIONS,
  },
  {
    id: 'interfaces',
    label: 'Interfaces',
    path: 'interfaces',
    control: 'table',
    width: 'full',
    since: '5.2',
    visibleIf: { field: 'custom_interfaces', eq: 'YES' },
    columns: interfacesColumns,
  },
  {
    id: 'status',
    label: 'Create enabled',
    path: 'status',
    control: 'checkbox',
    since: '5.0',
    checkedValue: 'ENABLED',
    uncheckedValue: 'DISABLED',
    defaultValue: 'ENABLED',
  },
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
    since: '5.2',
    columns: [
      { label: 'Name', path: 'tag', control: 'text', required: true },
      { label: 'Value', path: 'value', control: 'text' },
    ],
  },
];

const macrosTabRows: FormRow[] = [
  {
    id: 'macros',
    label: 'Macros',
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

const inventoryTabRows: FormRow[] = [
  {
    id: 'inventory_mode',
    label: 'Inventory mode',
    path: 'inventory_mode',
    control: 'radio',
    width: 'standard',
    since: '5.0',
    options: INVENTORY_MODE_OPTIONS,
  },
];

export const hostPrototypeLayout: FormLayout = {
  kind: 'host-prototype',
  tabs: [
    { id: 'host-tab', label: 'Host', sections: [{ id: 'host', label: null, rows: hostTabRows }] },
    { id: 'tags-tab', label: 'Tags', sections: [{ id: 'tags', label: null, rows: tagsTabRows }] },
    {
      id: 'macros-tab',
      label: 'Macros',
      sections: [{ id: 'macros', label: null, rows: macrosTabRows }],
    },
    {
      id: 'inventory-tab',
      label: 'Inventory',
      sections: [{ id: 'inventory', label: null, rows: inventoryTabRows }],
    },
  ],
};
