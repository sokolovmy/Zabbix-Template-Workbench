/**
 * Раскладка формы Discovery rule / Discovery prototype (карточка F1, сессия Y5):
 * только данные.
 *
 * Порядок строк – ровно как в PHP-форме `ui/app/views/lldrule.edit.php`
 * (партиалы `lldrule.edit.lldrule.tab.php`, `item.edit.preprocessing.tab.php`,
 * `lldrule.edit.lldmacros.tab.php`, `lldrule.edit.filters.tab.php`, вкладка
 * Overrides построена инлайн в `lldrule.edit.php`; коммит `zabbix.lock`).
 * Пути – в схеме 8.2 (`schemas/8.2.json`, ветка
 * hosts→host→discovery_rules→discovery_rule); видимость – из
 * `CItemData::fieldSwitchingConfiguration(['is_discovery_rule' => true])` и
 * условий `if` схемы; подписи и ширины – как в Zabbix (tiny/small → small,
 * big → full).
 *
 * В схеме 8.2 нет отдельной ветки для прототипов обнаружения
 * (`discovery_prototypes` отсутствует; `src/core/model/model.ts:387` обрабатывает
 * это defensively). Раскладка `discovery-prototype` поэтому переиспользует те же
 * строки, что и `discovery-rule`; тест покрытия для прототипа идёт против той же
 * ветки `discovery_rule`. Первая вкладка называется «Discovery prototype».
 *
 * Строки, которых нет в файле шаблона (Parent discovery rules, Discovered by,
 * Custom intervals, Host interface, кнопки), перечислены в
 * `docs/forms/discovery-rule.md`; здесь их нет. Один `path` может стоять в
 * нескольких строках (params, authtype, username, password) – показывает строго
 * одна (см. `visibleIf`).
 */
import type {
  FormLayout,
  FormOption,
  FormRow,
  TableColumn,
  VisibleCondition,
} from '../../../docs/contracts/view';
import { ERROR_HANDLER_OPTIONS, PREPROCESSING_TYPE_OPTIONS } from './item.layout';

const TYPE_OPTIONS: FormOption[] = [
  { value: 'ZABBIX_PASSIVE', label: 'Zabbix agent' },
  { value: 'ZABBIX_ACTIVE', label: 'Zabbix agent (active)' },
  { value: 'SIMPLE', label: 'Simple check' },
  { value: 'SNMP_AGENT', label: 'SNMP agent' },
  { value: 'SNMP_TRAP', label: 'SNMP trap' },
  { value: 'INTERNAL', label: 'Zabbix internal' },
  { value: 'TRAP', label: 'Zabbix trapper' },
  { value: 'EXTERNAL', label: 'External check' },
  { value: 'ODBC', label: 'Database monitor' },
  { value: 'HTTP_AGENT', label: 'HTTP agent' },
  { value: 'IPMI', label: 'IPMI agent' },
  { value: 'SSH', label: 'SSH agent' },
  { value: 'TELNET', label: 'TELNET agent' },
  { value: 'JMX', label: 'JMX agent' },
  { value: 'CALCULATED', label: 'Calculated' },
  { value: 'DEPENDENT', label: 'Dependent item' },
  { value: 'SCRIPT', label: 'Script' },
  { value: 'BROWSER', label: 'Browser' },
  { value: 'TELEMETRY_QUERY', label: 'Telemetry query' },
];

const HTTP_AUTHTYPE_OPTIONS: FormOption[] = [
  { value: 'NONE', label: 'None' },
  { value: 'BASIC', label: 'Basic' },
  { value: 'NTLM', label: 'NTLM' },
  { value: 'KERBEROS', label: 'Kerberos' },
  { value: 'DIGEST', label: 'Digest' },
];

const SSH_AUTHTYPE_OPTIONS: FormOption[] = [
  { value: 'PASSWORD', label: 'Password' },
  { value: 'PUBLIC_KEY', label: 'Public key' },
];

const DELAY_TYPES = [
  'ZABBIX_PASSIVE',
  'ZABBIX_ACTIVE',
  'SIMPLE',
  'INTERNAL',
  'EXTERNAL',
  'ODBC',
  'IPMI',
  'SSH',
  'TELNET',
  'CALCULATED',
  'JMX',
  'HTTP_AGENT',
  'SNMP_AGENT',
  'SCRIPT',
  'BROWSER',
  'TELEMETRY_QUERY',
];

const TIMEOUT_TYPES = [
  'ZABBIX_PASSIVE',
  'ZABBIX_ACTIVE',
  'SIMPLE',
  'EXTERNAL',
  'ODBC',
  'SSH',
  'TELNET',
  'HTTP_AGENT',
  'SNMP_AGENT',
  'SCRIPT',
  'BROWSER',
  'TELEMETRY_QUERY',
];

const isType = (...types: string[]): VisibleCondition => ({ field: 'type', in: types });

const isHttpAgent: VisibleCondition = isType('HTTP_AGENT');

const httpAuthCredentials: VisibleCondition = {
  all: [isHttpAgent, { field: 'authtype', in: ['BASIC', 'NTLM', 'KERBEROS', 'DIGEST'] }],
};

const sshPublicKey: VisibleCondition = {
  all: [isType('SSH'), { field: 'authtype', eq: 'PUBLIC_KEY' }],
};

const pairColumns: TableColumn[] = [
  { label: 'Name', path: 'name', control: 'text' },
  { label: 'Value', path: 'value', control: 'text' },
];

const lldMacroColumns: TableColumn[] = [
  { label: 'LLD macro', path: 'lld_macro', control: 'text', required: true },
  { label: 'JSONPath', path: 'path', control: 'text' },
];

/** Операторы условий LLD-фильтра (lldrule.edit.filters.tab.php): только regex/exists. */
const LLD_OPERATOR_OPTIONS: FormOption[] = [
  { value: 'MATCHES_REGEX', label: 'matches' },
  { value: 'NOT_MATCHES_REGEX', label: 'does not match' },
  { value: 'EXISTS', label: 'exists' },
  { value: 'NOT_EXISTS', label: 'does not exist' },
];

const EVALTYPE_OPTIONS: FormOption[] = [
  { value: 'AND_OR', label: 'And/Or' },
  { value: 'AND', label: 'And' },
  { value: 'OR', label: 'Or' },
  { value: 'FORMULA', label: 'Custom expression' },
];

const PRIORITY_OPTIONS: FormOption[] = [
  { value: 'NOT_CLASSIFIED', label: 'Not classified' },
  { value: 'INFO', label: 'Information' },
  { value: 'WARNING', label: 'Warning' },
  { value: 'AVERAGE', label: 'Average' },
  { value: 'HIGH', label: 'High' },
  { value: 'DISASTER', label: 'Disaster' },
];

const filterConditionColumns: TableColumn[] = [
  { label: 'Label', path: 'formulaid', control: 'text' },
  { label: 'Macro', path: 'macro', control: 'text', required: true },
  // Заголовок колонки оператора в PHP пустой (lldrule.edit.filters.tab.php).
  { label: '', path: 'operator', control: 'select', options: LLD_OPERATOR_OPTIONS },
  { label: 'Regular expression', path: 'value', control: 'text', required: true },
];

/**
 * Колонки операций override – редактор popup.lldoperation.php (порядок строк
 * формы: Object, Condition, Create enabled, Discover, Update interval,
 * History, Trends, Severity, Link templates, Tags, Host inventory); условия
 * видимости – `if` схемы по `operationobject`.
 */
const operationColumns: TableColumn[] = [
  {
    label: 'Object',
    path: 'operationobject',
    control: 'select',
    options: [
      { value: 'ITEM_PROTOTYPE', label: 'Item prototype' },
      { value: 'TRIGGER_PROTOTYPE', label: 'Trigger prototype' },
      { value: 'GRAPH_PROTOTYPE', label: 'Graph prototype' },
      { value: 'HOST_PROTOTYPE', label: 'Host prototype' },
      { value: 'LLD_RULE_PROTOTYPE', label: 'Discovery prototype' },
    ],
  },
  {
    label: 'Condition',
    path: 'operator',
    control: 'select',
    options: [
      { value: 'EQUAL', label: 'equals' },
      { value: 'NOT_EQUAL', label: 'does not equal' },
      { value: 'LIKE', label: 'contains' },
      { value: 'NOT_LIKE', label: 'does not contain' },
      { value: 'REGEXP', label: 'matches' },
      { value: 'NOT_REGEXP', label: 'does not match' },
    ],
  },
  { label: 'Value', path: 'value', control: 'text' },
  {
    label: 'Create enabled',
    path: 'status',
    control: 'checkbox',
    visibleIf: {
      field: 'operationobject',
      in: ['ITEM_PROTOTYPE', 'TRIGGER_PROTOTYPE', 'HOST_PROTOTYPE', 'LLD_RULE_PROTOTYPE'],
    },
  },
  {
    label: 'Discover',
    path: 'discover',
    control: 'checkbox',
  },
  {
    label: 'Update interval',
    path: 'delay',
    control: 'interval',
    visibleIf: { field: 'operationobject', in: ['ITEM_PROTOTYPE', 'LLD_RULE_PROTOTYPE'] },
  },
  {
    label: 'History',
    path: 'history',
    control: 'text',
    visibleIf: { field: 'operationobject', eq: 'ITEM_PROTOTYPE' },
  },
  {
    label: 'Trends',
    path: 'trends',
    control: 'text',
    visibleIf: { field: 'operationobject', eq: 'ITEM_PROTOTYPE' },
  },
  {
    label: 'Severity',
    path: 'severity',
    control: 'select',
    options: PRIORITY_OPTIONS,
    visibleIf: { field: 'operationobject', eq: 'TRIGGER_PROTOTYPE' },
  },
  {
    label: 'Link templates',
    path: 'templates',
    control: 'table',
    optionSource: { kind: 'templates' },
    visibleIf: { field: 'operationobject', eq: 'HOST_PROTOTYPE' },
    columns: [{ label: 'Name', path: 'name', control: 'text' }],
  },
  {
    label: 'Tags',
    path: 'tags',
    control: 'table',
    visibleIf: {
      field: 'operationobject',
      in: ['ITEM_PROTOTYPE', 'TRIGGER_PROTOTYPE', 'HOST_PROTOTYPE'],
    },
    columns: [
      { label: 'Name', path: 'tag', control: 'text' },
      { label: 'Value', path: 'value', control: 'text' },
    ],
  },
  {
    label: 'Host inventory',
    path: 'inventory_mode',
    control: 'select',
    options: [
      { value: 'DISABLED', label: 'Disabled' },
      { value: 'MANUAL', label: 'Manual' },
      { value: 'AUTOMATIC', label: 'Automatic' },
    ],
    visibleIf: { field: 'operationobject', eq: 'HOST_PROTOTYPE' },
  },
];

const overrideColumns: TableColumn[] = [
  { label: 'Name', path: 'name', control: 'text', required: true },
  {
    label: 'Stop processing',
    path: 'stop',
    control: 'checkbox',
  },
  {
    label: 'Filter',
    path: 'filter',
    control: 'table',
    columns: [
      {
        label: 'Type of calculation',
        path: 'evaltype',
        control: 'select',
        options: EVALTYPE_OPTIONS,
      },
      { label: 'Formula', path: 'formula', control: 'code' },
      {
        label: 'Conditions',
        path: 'conditions',
        control: 'table',
        columns: filterConditionColumns,
      },
    ],
  },
  { label: 'Operations', path: 'operations', control: 'table', columns: operationColumns },
];

const itemTabRows: FormRow[] = [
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
    id: 'type',
    label: 'Type',
    path: 'type',
    control: 'select',
    defaultValue: 'ZABBIX_PASSIVE',
    width: 'standard',
    since: '5.0',
    options: TYPE_OPTIONS,
  },
  {
    id: 'key',
    label: 'Key',
    path: 'key',
    control: 'text',
    width: 'standard',
    required: true,
    since: '5.0',
  },
  {
    id: 'url',
    label: 'URL',
    path: 'url',
    control: 'text',
    width: 'standard',
    required: true,
    visibleIf: isHttpAgent,
    since: '5.0',
  },
  {
    id: 'query_fields',
    label: 'Query fields',
    path: 'query_fields',
    control: 'table',
    width: 'full',
    visibleIf: isHttpAgent,
    since: '5.0',
    columns: pairColumns,
  },
  {
    id: 'parameters',
    label: 'Parameters',
    path: 'parameters',
    control: 'table',
    width: 'standard',
    visibleIf: isType('SCRIPT', 'BROWSER'),
    since: '5.2',
    columns: pairColumns,
  },
  {
    id: 'script',
    label: 'Script',
    path: 'params',
    control: 'code',
    width: 'standard',
    required: true,
    visibleIf: isType('SCRIPT'),
    since: '5.2',
  },
  {
    id: 'browser_script',
    label: 'Script',
    path: 'params',
    control: 'code',
    width: 'standard',
    required: true,
    visibleIf: isType('BROWSER'),
    since: '7.0',
  },
  {
    id: 'request_method',
    label: 'Request type',
    path: 'request_method',
    control: 'select',
    width: 'standard',
    visibleIf: isHttpAgent,
    since: '5.0',
    options: [
      { value: 'GET', label: 'GET' },
      { value: 'POST', label: 'POST' },
      { value: 'PUT', label: 'PUT' },
      { value: 'HEAD', label: 'HEAD' },
    ],
  },
  {
    id: 'post_type',
    label: 'Request body type',
    path: 'post_type',
    control: 'radio',
    visibleIf: isHttpAgent,
    since: '5.0',
    options: [
      { value: 'RAW', label: 'Raw data' },
      { value: 'JSON', label: 'JSON data' },
      { value: 'XML', label: 'XML data' },
    ],
  },
  {
    id: 'posts',
    label: 'Request body',
    path: 'posts',
    control: 'textarea',
    width: 'standard',
    visibleIf: isHttpAgent,
    since: '5.0',
  },
  {
    id: 'headers',
    label: 'Headers',
    path: 'headers',
    control: 'table',
    width: 'full',
    visibleIf: isHttpAgent,
    since: '5.0',
    columns: pairColumns,
  },
  {
    id: 'status_codes',
    label: 'Required status codes',
    path: 'status_codes',
    control: 'text',
    width: 'standard',
    visibleIf: isHttpAgent,
    since: '5.0',
  },
  {
    id: 'follow_redirects',
    label: 'Follow redirects',
    path: 'follow_redirects',
    control: 'checkbox',
    visibleIf: isHttpAgent,
    since: '5.0',
    checkedValue: 'YES',
    uncheckedValue: 'NO',
    defaultValue: 'YES',
  },
  {
    id: 'retrieve_mode',
    label: 'Retrieve mode',
    path: 'retrieve_mode',
    control: 'radio',
    visibleIf: isHttpAgent,
    since: '5.0',
    options: [
      { value: 'BODY', label: 'Body' },
      { value: 'HEADERS', label: 'Headers' },
      { value: 'BOTH', label: 'Body and headers' },
    ],
  },
  {
    id: 'output_format',
    label: 'Convert to JSON',
    path: 'output_format',
    control: 'checkbox',
    visibleIf: isHttpAgent,
    since: '5.0',
    checkedValue: 'JSON',
    uncheckedValue: 'RAW',
  },
  {
    id: 'http_proxy',
    label: 'HTTP proxy',
    path: 'http_proxy',
    control: 'text',
    width: 'standard',
    visibleIf: isHttpAgent,
    since: '5.0',
  },
  {
    id: 'http_authtype',
    label: 'HTTP authentication',
    path: 'authtype',
    control: 'select',
    width: 'standard',
    visibleIf: isHttpAgent,
    since: '5.0',
    options: HTTP_AUTHTYPE_OPTIONS,
  },
  {
    id: 'http_username',
    label: 'User name',
    path: 'username',
    control: 'text',
    width: 'standard',
    visibleIf: httpAuthCredentials,
    since: '5.0',
  },
  {
    id: 'http_password',
    label: 'Password',
    path: 'password',
    control: 'text',
    width: 'standard',
    visibleIf: httpAuthCredentials,
    since: '5.0',
  },
  {
    id: 'verify_peer',
    label: 'SSL verify peer',
    path: 'verify_peer',
    control: 'checkbox',
    visibleIf: isHttpAgent,
    since: '5.0',
    checkedValue: 'YES',
    uncheckedValue: 'NO',
  },
  {
    id: 'verify_host',
    label: 'SSL verify host',
    path: 'verify_host',
    control: 'checkbox',
    visibleIf: isHttpAgent,
    since: '5.0',
    checkedValue: 'YES',
    uncheckedValue: 'NO',
  },
  {
    id: 'ssl_cert_file',
    label: 'SSL certificate file',
    path: 'ssl_cert_file',
    control: 'text',
    width: 'standard',
    visibleIf: isHttpAgent,
    since: '5.0',
  },
  {
    id: 'ssl_key_file',
    label: 'SSL key file',
    path: 'ssl_key_file',
    control: 'text',
    width: 'standard',
    visibleIf: isHttpAgent,
    since: '5.0',
  },
  {
    id: 'ssl_key_password',
    label: 'SSL key password',
    path: 'ssl_key_password',
    control: 'text',
    width: 'standard',
    visibleIf: isHttpAgent,
    since: '5.0',
  },
  {
    id: 'master_item',
    label: 'Master item',
    path: 'master_item.key',
    control: 'select',
    width: 'standard',
    required: true,
    visibleIf: isType('DEPENDENT'),
    since: '5.0',
    optionSource: { kind: 'items' },
  },
  {
    id: 'snmp_oid',
    label: 'SNMP OID',
    path: 'snmp_oid',
    control: 'text',
    width: 'standard',
    required: true,
    visibleIf: isType('SNMP_AGENT'),
    since: '5.0',
  },
  {
    id: 'ipmi_sensor',
    label: 'IPMI sensor',
    path: 'ipmi_sensor',
    control: 'text',
    width: 'standard',
    visibleIf: isType('IPMI'),
    since: '5.0',
  },
  {
    id: 'authtype',
    label: 'Authentication method',
    path: 'authtype',
    control: 'select',
    width: 'standard',
    visibleIf: isType('SSH'),
    since: '5.0',
    options: SSH_AUTHTYPE_OPTIONS,
  },
  {
    id: 'jmx_endpoint',
    label: 'JMX endpoint',
    path: 'jmx_endpoint',
    control: 'text',
    width: 'standard',
    required: true,
    visibleIf: isType('JMX'),
    since: '5.0',
  },
  {
    id: 'username',
    label: 'User name',
    path: 'username',
    control: 'text',
    width: 'standard',
    visibleIf: isType('SIMPLE', 'ODBC', 'SSH', 'TELNET', 'JMX'),
    since: '5.0',
  },
  {
    id: 'publickey',
    label: 'Public key file',
    path: 'publickey',
    control: 'text',
    width: 'small',
    required: true,
    visibleIf: sshPublicKey,
    since: '5.0',
  },
  {
    id: 'privatekey',
    label: 'Private key file',
    path: 'privatekey',
    control: 'text',
    width: 'small',
    required: true,
    visibleIf: sshPublicKey,
    since: '5.0',
  },
  {
    id: 'passphrase',
    label: 'Key passphrase',
    path: 'password',
    control: 'text',
    width: 'standard',
    visibleIf: sshPublicKey,
    since: '5.0',
  },
  {
    id: 'password',
    label: 'Password',
    path: 'password',
    control: 'text',
    width: 'standard',
    visibleIf: {
      any: [
        isType('SIMPLE', 'ODBC', 'TELNET', 'JMX'),
        { all: [isType('SSH'), { field: 'authtype', eq: 'PASSWORD' }] },
      ],
    },
    since: '5.0',
  },
  {
    id: 'executed_script',
    label: 'Executed script',
    path: 'params',
    control: 'textarea',
    width: 'standard',
    required: true,
    visibleIf: isType('SSH', 'TELNET'),
    since: '5.0',
  },
  {
    id: 'sql_query',
    label: 'SQL query',
    path: 'params',
    control: 'textarea',
    width: 'standard',
    required: true,
    visibleIf: isType('ODBC'),
    since: '5.0',
  },
  {
    id: 'signal_type',
    label: 'Category',
    path: 'query.signal_type',
    control: 'select',
    width: 'standard',
    visibleIf: isType('TELEMETRY_QUERY'),
    since: '8.0',
    options: [
      { value: 'TRACES', label: 'Traces' },
      { value: 'METRICS', label: 'Metrics' },
      { value: 'LOGS', label: 'Logs' },
    ],
  },
  {
    id: 'metric_points',
    label: 'Metric points',
    path: 'query.metric_point_type',
    control: 'radio',
    visibleIf: { all: [isType('TELEMETRY_QUERY'), { field: 'query.signal_type', eq: 'METRICS' }] },
    since: '8.0',
    options: [
      { value: 'SUM', label: 'Sum' },
      { value: 'GAUGE', label: 'Gauge' },
      { value: 'HISTOGRAM', label: 'Histogram' },
      { value: 'EXPONENTIAL_HISTOGRAM', label: 'Exponential histogram' },
    ],
  },
  {
    id: 'columns',
    label: 'Columns',
    path: 'query.columns',
    control: 'table',
    width: 'standard',
    visibleIf: isType('TELEMETRY_QUERY'),
    since: '8.0',
    columns: [
      {
        label: 'Name',
        path: 'column',
        control: 'select',
        optionSource: { kind: 'telemetry-columns' },
      },
      { label: 'Key name', path: 'attribute_key', control: 'text' },
    ],
  },
  {
    id: 'aggregated_columns',
    label: 'Aggregated columns',
    path: 'query.aggregated_columns',
    control: 'table',
    width: 'standard',
    required: true,
    visibleIf: isType('TELEMETRY_QUERY'),
    since: '8.0',
    columns: [
      {
        label: 'Function',
        path: 'function',
        control: 'select',
        options: [
          { value: 'MIN', label: 'min' },
          { value: 'MAX', label: 'max' },
          { value: 'AVG', label: 'avg' },
          { value: 'COUNT', label: 'count' },
          { value: 'SUM', label: 'sum' },
          { value: 'PERCENTILE', label: 'percentile' },
        ],
      },
      { label: 'Column', path: 'column', control: 'text' },
      {
        label: 'Percentile',
        path: 'parameters',
        control: 'number',
        visibleIf: { field: 'function', eq: 'PERCENTILE' },
      },
      { label: 'Alias', path: 'alias', control: 'text', required: true },
    ],
  },
  {
    id: 'evaltype',
    label: 'Type of calculation',
    path: 'query.filter.evaltype',
    control: 'select',
    width: 'standard',
    visibleIf: isType('TELEMETRY_QUERY'),
    since: '8.0',
    options: EVALTYPE_OPTIONS,
  },
  {
    id: 'query_formula',
    label: '',
    path: 'query.filter.formula',
    control: 'code',
    width: 'standard',
    visibleIf: {
      all: [isType('TELEMETRY_QUERY'), { field: 'query.filter.evaltype', eq: 'FORMULA' }],
    },
    since: '8.0',
  },
  {
    id: 'conditions',
    label: 'Conditions',
    path: 'query.filter.conditions',
    control: 'table',
    width: 'standard',
    visibleIf: isType('TELEMETRY_QUERY'),
    since: '8.0',
    columns: [
      {
        label: 'Column',
        path: 'column',
        control: 'select',
        optionSource: { kind: 'telemetry-columns' },
      },
      { label: 'Key name', path: 'attribute_key', control: 'text' },
      {
        label: 'Operator',
        path: 'operator',
        control: 'select',
        options: [
          { value: 'EQUAL', label: 'equals' },
          { value: 'NOT_EQUAL', label: 'does not equal' },
          { value: 'LIKE', label: 'contains' },
          { value: 'NOT_LIKE', label: 'does not contain' },
          { value: 'EXISTS', label: 'exists' },
          { value: 'GREATER_OR_EQUAL', label: 'is greater than or equals' },
          { value: 'LESS_OR_EQUAL', label: 'is less than or equals' },
        ],
      },
      {
        label: 'Value',
        path: 'value',
        control: 'text',
        visibleIf: { field: 'operator', notIn: ['EXISTS'] },
      },
    ],
  },
  {
    id: 'delay',
    label: 'Update interval',
    path: 'delay',
    control: 'interval',
    width: 'small',
    required: true,
    visibleIf: isType(...DELAY_TYPES),
    since: '5.0',
  },
  {
    id: 'time_shift',
    label: 'Time shift',
    path: 'time_shift',
    control: 'interval',
    width: 'small',
    required: true,
    visibleIf: isType('TELEMETRY_QUERY'),
    since: '8.0',
  },
  {
    id: 'lookback_limit',
    label: 'Lookback limit',
    path: 'lookback_limit',
    control: 'interval',
    width: 'small',
    required: true,
    visibleIf: isType('TELEMETRY_QUERY'),
    since: '8.0',
  },
  {
    id: 'granularity',
    label: 'Granularity',
    path: 'granularity',
    control: 'interval',
    width: 'small',
    required: true,
    visibleIf: isType('TELEMETRY_QUERY'),
    since: '8.0',
  },
  {
    id: 'timeout',
    label: 'Timeout',
    path: 'timeout',
    control: 'text',
    width: 'small',
    required: true,
    visibleIf: isType(...TIMEOUT_TYPES),
    since: '5.0',
  },
  {
    id: 'lifetime',
    label: 'Delete lost resources',
    path: 'lifetime',
    control: 'interval',
    width: 'small',
    required: true,
    since: '5.0',
  },
  {
    id: 'enabled_lifetime',
    label: 'Disable lost resources',
    path: 'enabled_lifetime',
    control: 'interval',
    width: 'small',
    required: true,
    since: '5.0',
  },
  {
    id: 'allow_traps',
    label: 'Enable trapping',
    path: 'allow_traps',
    control: 'checkbox',
    visibleIf: isHttpAgent,
    since: '5.0',
    checkedValue: 'YES',
    uncheckedValue: 'NO',
  },
  {
    id: 'allowed_hosts',
    label: 'Allowed hosts',
    path: 'allowed_hosts',
    control: 'text',
    width: 'standard',
    visibleIf: {
      any: [isType('TRAP'), { all: [isHttpAgent, { field: 'allow_traps', eq: 'YES' }] }],
    },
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

const preprocessingTabRows: FormRow[] = [
  {
    id: 'preprocessing',
    label: 'Preprocessing steps',
    path: 'preprocessing',
    control: 'table',
    width: 'full',
    since: '5.0',
    columns: [
      { label: 'Type', path: 'type', control: 'select', options: PREPROCESSING_TYPE_OPTIONS },
      { label: 'Parameters', path: 'parameters' },
      { label: 'Custom on fail', path: 'error_handler', control: 'select', options: ERROR_HANDLER_OPTIONS },
      { label: 'Custom on fail parameters', path: 'error_handler_params', control: 'text' },
    ],
  },
];

const lldMacrosTabRows: FormRow[] = [
  {
    id: 'lld_macro_paths',
    label: 'LLD macros',
    path: 'lld_macro_paths',
    control: 'table',
    width: 'full',
    since: '5.0',
    columns: lldMacroColumns,
  },
];

const filtersTabRows: FormRow[] = [
  {
    id: 'filters_evaltype',
    label: 'Type of calculation',
    path: 'filter.evaltype',
    control: 'select',
    defaultValue: 'AND_OR',
    width: 'standard',
    since: '5.0',
    options: EVALTYPE_OPTIONS,
  },
  {
    id: 'filters_formula',
    label: '',
    path: 'filter.formula',
    control: 'code',
    width: 'standard',
    visibleIf: { field: 'filter.evaltype', eq: 'FORMULA' },
    since: '5.0',
  },
  {
    id: 'filters_conditions',
    label: 'Filters',
    path: 'filter.conditions',
    control: 'table',
    width: 'full',
    since: '5.0',
    columns: filterConditionColumns,
  },
];

const overridesTabRows: FormRow[] = [
  {
    id: 'overrides',
    label: 'Overrides',
    path: 'overrides',
    control: 'table',
    width: 'full',
    since: '5.0',
    columns: overrideColumns,
  },
];

const baseTabs: FormLayout['tabs'] = [
  {
    id: 'lldrule-tab',
    label: 'Discovery rule',
    sections: [{ id: 'lldrule', label: null, rows: itemTabRows }],
  },
  {
    id: 'processing-tab',
    label: 'Preprocessing',
    sections: [{ id: 'preprocessing', label: null, rows: preprocessingTabRows }],
  },
  {
    id: 'lldrule-macros-tab',
    label: 'LLD macros',
    sections: [{ id: 'lld-macros', label: null, rows: lldMacrosTabRows }],
  },
  {
    id: 'lldrule-filters-tab',
    label: 'Filters',
    sections: [{ id: 'filters', label: null, rows: filtersTabRows }],
  },
  {
    id: 'overrides-tab',
    label: 'Overrides',
    sections: [{ id: 'overrides', label: null, rows: overridesTabRows }],
  },
];

export const discoveryRuleLayout: FormLayout = { kind: 'discovery-rule', tabs: baseTabs };

/**
 * Прототип обнаружения: та же форма, но подпись status – «Create enabled» и
 * есть строка «Discover» (PHP `lldrule.edit.prototype.tab.php`; в схеме
 * `discover` есть только при `parent_discovery_rule`).
 */
const discoverPrototypeRow: FormRow = {
  id: 'discover',
  label: 'Discover',
  path: 'discover',
  control: 'checkbox',
  since: '7.4',
  checkedValue: 'DISCOVER',
  uncheckedValue: 'NO_DISCOVER',
  defaultValue: 'DISCOVER',
};

export const discoveryPrototypeLayout: FormLayout = {
  kind: 'discovery-prototype',
  tabs: baseTabs.map((tab) => {
    if (tab.label !== 'Discovery rule') return tab;
    const section = tab.sections[0]!;
    return {
      ...tab,
      label: 'Discovery prototype',
      sections: [
        {
          ...section,
          rows: [
            ...section.rows.map((row) =>
              row.id === 'status' ? { ...row, label: 'Create enabled' } : row,
            ),
            discoverPrototypeRow,
          ],
        },
      ],
    };
  }),
};
