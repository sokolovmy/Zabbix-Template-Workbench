#!/usr/bin/env node
/**
 * Эталонный шаблон «со всеми фичами» по схеме версии:
 * все поля и все значения перечислений. `node test/golden/generate.js 5.0`
 * Правильность проверяет не генератор, а Zabbix (validate.php, импорт).
 */
'use strict';
const fs = require('node:fs');
const path = require('node:path');

const version = process.argv[2] ?? '5.0';
const schema = require(`../../schemas/${version}.json`);
const HOST = 'Golden template';
const KEY = 'golden.key[0_0]';
const LIST = 4;
const MAP = 2;

const NEEDED = new Set(
  'name key uuid host template macro expression type value item items graph_items groups group params color tag url steps step newvalue formulaid group_links group_link group'.split(
    ' ',
  ),
);
/** `authtype` элемента зависит от типа, в схеме это условие. */
const AUTHTYPE = { HTTP_AGENT: ['NONE', 'BASIC', 'NTLM'], SSH: ['PASSWORD', 'PUBLIC_KEY'] };

/** Поля элемента, допустимые только у этих типов (`CItemGeneral` 5.0). */
const HTTP = ['HTTP_AGENT'];
const LOGIN = ['SSH', 'TELNET', 'ODBC', 'JMX', 'HTTP_AGENT'];
const ONLY = {
  snmp_oid: ['SNMP_AGENT'],
  jmx_endpoint: ['JMX'],
  ipmi_sensor: ['IPMI'],
  params: ['SSH', 'TELNET', 'ODBC', 'CALCULATED', 'SCRIPT', 'BROWSER'],
  parameters: ['SCRIPT', 'BROWSER'],
  username: LOGIN,
  password: LOGIN,
  publickey: ['SSH'],
  privatekey: ['SSH'],
  allowed_hosts: ['TRAP', 'HTTP_AGENT'],
  ...Object.fromEntries(
    (
      'url query_fields posts status_codes follow_redirects post_type http_proxy headers timeout ' +
      'retrieve_mode request_method output_format verify_peer verify_host ssl_cert_file ' +
      'ssl_key_file ssl_key_password allow_traps'
    )
      .split(' ')
      .map((f) => [f, f === 'timeout' ? ['HTTP_AGENT', 'SCRIPT', 'BROWSER'] : HTTP]),
  ),
};
/** Особый формат ключа. */
const KEYS = {
  SNMP_TRAP: (id) => `snmptrap[golden${id}]`,
  AGGREGATE: (id) => `grpsum["Templates/Golden","golden${id}",last]`,
  SSH: (id) => `ssh.run[golden${id}]`,
  TELNET: (id) => `telnet.run[golden${id}]`,
  ODBC: (id) => `db.odbc.select[golden${id}]`,
};
/** Запрос телеметрии (8.0): структура условная, задаётся готовым примером. */
const QUERY = [
  ['signal_type', 'METRICS'],
  ['metric_point_type', 'SUM'],
  ['columns', [['column', [['column', 'MetricName']]]]],
  [
    'aggregated_columns',
    [
      [
        'aggregated_column',
        [
          ['function', 'MAX'],
          ['column', 'Value'],
          ['alias', 'max_value'],
        ],
      ],
    ],
  ],
  [
    'filter',
    [
      ['evaltype', 'AND_OR'],
      [
        'conditions',
        [
          [
            'condition',
            [
              ['column', 'MetricName'],
              ['value', 'golden'],
              ['operator', 'EQUAL'],
            ],
          ],
        ],
      ],
    ],
  ],
];
const NO_DELAY = ['TRAP', 'SNMP_TRAP', 'DEPENDENT'];

/** Параметры шагов препроцессинга 5.0 (строки через `\n`). */
const PARAMS = {
  MULTIPLIER: '10',
  RTRIM: 'x',
  LTRIM: 'x',
  TRIM: 'x',
  REGEX: 'a(.)\n\\1',
  XMLPATH: '/a',
  JSONPATH: '$.a',
  IN_RANGE: '1\n10',
  MATCHES_REGEX: 'a',
  NOT_MATCHES_REGEX: 'b',
  CHECK_JSON_ERROR: '$.error',
  CHECK_XML_ERROR: '/error',
  CHECK_REGEX_ERROR: 'err(.)\n\\1',
  DISCARD_UNCHANGED_HEARTBEAT: '1h',
  JAVASCRIPT: 'return value;',
  PROMETHEUS_PATTERN: 'up\n',
  CSV_TO_JSON: ',\n"\n1',
  STR_REPLACE: 'a\nb',
  SNMP_WALK_VALUE: '1.3.6.1\n0',
  SNMP_WALK_TO_JSON: 'name\n1.3.6.1\n0',
  SNMP_GET_VALUE: '1',
};
/** Шаги, которых в одном элементе не может быть вместе: второй – в следующий. */
const EXCLUSIVE = [
  ['SIMPLE_CHANGE', 'CHANGE_PER_SECOND'],
  ['DISCARD_UNCHANGED', 'DISCARD_UNCHANGED_HEARTBEAT'],
  ['PROMETHEUS_PATTERN', 'PROMETHEUS_TO_JSON'],
];
const HANDLERS = ['DISCARD_VALUE', 'CUSTOM_VALUE', 'CUSTOM_ERROR'];

/** Два набора шагов, вместе покрывающие все типы версии. */
function preprocessing(types, second) {
  const later = new Set(EXCLUSIVE.map((pair) => pair[1]));
  const list = types.filter((t) => later.has(t) === second);
  return list.map((type) => {
    let text = PARAMS[type] ?? '';
    // С 6.0 у Prometheus pattern три параметра.
    if (type === 'PROMETHEUS_PATTERN' && Number(version) >= 6.0) text = 'up\nvalue\n';
    // С 7.0 у проверки «не поддерживается» есть режим: -1 – любая ошибка.
    if (type === 'CHECK_NOT_SUPPORTED' && Number(version) >= 7.0) text = '-1';
    const step = [['type', type]];
    // 5.0 хранит параметры строкой, дальше – списком.
    if (version === '5.0') step.push(['params', text]);
    else {
      step.push(['parameters', text.split('\n').map((p) => ['parameter', p])]);
    }
    // Обработчик ошибок есть не у всех шагов (у Trim и Discard его нет).
    const handled = HANDLERS[['MULTIPLIER', 'REGEX', 'JSONPATH'].indexOf(type)];
    if (handled) {
      step.push(['error_handler', handled]);
      if (handled !== 'DISCARD_VALUE') step.push(['error_handler_params', 'x']);
    }
    return ['step', step];
  });
}

/** До 5.4 – `{host:key.last()}`, дальше – `last(/host/key)`. */
const NEW_SYNTAX = Number(version) >= 5.4;
const expr = (key, n) =>
  NEW_SYNTAX ? `last(/${HOST}/${key})=${n}` : `{${HOST}:${key}.last()}=${n}`;

/** В схемах 7.0+ часть узлов описана кратко: структуру и значения берём из 6.0. */
function enrich(rule, older) {
  // Условные правила (`[{if…}, {else}]`): берём 6.0, для новых полей – первую ветку.
  if (Array.isArray(rule.rules)) return older ?? { ...rule.rules[0] };
  if (!older) {
    if (!rule.rules) return rule;
    const rules = Object.entries(rule.rules).map(([k, v]) => [k, enrich(v)]);
    return { ...rule, rules: Object.fromEntries(rules) };
  }
  const out = { ...rule };
  for (const key of ['in', 'prefix', 'type']) if (out[key] === undefined) out[key] = older[key];
  if (out.rules === undefined && older.rules !== undefined) {
    out.rules = older.rules;
    out.type = older.type;
  } else if (out.rules !== undefined) {
    out.rules = Object.fromEntries(
      Object.entries(out.rules).map(([k, v]) => [k, enrich(v, older.rules?.[k])]),
    );
  }
  return out;
}
const values = (rule, name) => {
  if (rule.in && !Array.isArray(rule.in)) return Object.values(rule.in);
  return null;
};

/** Строковое значение поля по его имени; `id` делает имена и ключи уникальными. */
function sample(name, at, id) {
  if (name === 'uuid') {
    const hex = require('node:crypto').createHash('md5').update(`${at}${id}`).digest('hex');
    return hex.replace(/^(.{12}).(.{3})./, '$14$28');
  }
  if (/(valuemap|value_map)\/name$/.test(at)) return 'Golden map';
  if (/applications?\/application(_prototype)?\/name$/.test(at)) return 'Golden app';
  if (/group_links\/group_link\/group\/name$/.test(at)) return 'Templates/Golden';
  if (/group_prototypes\/group_prototype\/name$/.test(at)) return `{#GOLDEN}_${id}`;
  if (/groups\/(group|template_group|host_group)\/name$/.test(at)) return 'Templates/Golden';
  if (/templates\/template\/(templates\/template\/)?(name|template)$/.test(at)) {
    return /(template|host_prototype)\/templates/.test(at) ? 'Golden linked' : HOST;
  }
  if (/host_prototype\/(host|name)$/.test(at)) return `golden_{#GOLDEN}_${id}`;
  if (name === 'host') return HOST;
  if (name === 'name') return `Name ${id}`;
  if (name === 'key' && /item_prototype\/key$/.test(at) && !at.includes('master_item')) {
    return `golden.proto[{#GOLDEN},${id}]`;
  }
  // `KEY` – у первого элемента шаблона и в ссылках на него.
  const first = /items\/item\/key$/.test(at) && id.endsWith('_0');
  if (name === 'key')
    return first || /(master_item|graph_item\/item)\/key$/.test(at)
      ? KEY
      : `golden.${/discovery_rule\/key$/.test(at) ? 'lld' : 'key'}[${id}]`;
  if (/expression$/.test(name)) return expr(KEY, 0);
  if (name === 'step' && at.includes('/overrides/'))
    return String(Number(id.split('_').at(-1)) + 1);
  if (name === 'formulaid') return String.fromCharCode(65 + Number(id.split('_').at(-1)));
  if (name === 'macro') return at.includes('/conditions/') ? '{#GOLDEN}' : `{$GOLDEN_${id}}`;
  if (name === 'lld_macro') return `{#GOLDEN_${id}}`;
  if (name === 'path') return '$.golden';
  if (name === 'delay') return '1m';
  if (/^(history|trends|lifetime|enabled_lifetime)$/.test(name))
    return name === 'enabled_lifetime' ? '1d' : '7d';
  if (name === 'timeout') return '3s';
  if (name === 'url') return 'http://localhost/';
  if (name === 'color') return '1A7C11';
  if (/^(port|step|width|height|sortorder|sorder)$/.test(name))
    return /width|height/.test(name) ? '500' : '1';
  return `${name} ${id}`;
}

function build(rule, name, at, id, full, index) {
  if (/^y(min|max)_item_1$/.test(name))
    return [
      ['host', HOST],
      ['key', KEY],
    ];
  if (rule.type & LIST) {
    const child = rule.prefix ?? Object.keys(rule.rules)[0];
    const item = rule.rules[child];
    // Столько элементов, чтобы прошли все значения самого длинного перечисления.
    const count = full
      ? Math.max(1, ...Object.entries(item.rules ?? {}).map(([n, r]) => values(r, n)?.length ?? 1))
      : 1;
    return Array.from({ length: count }, (_, i) => [
      child,
      build(item, child, `${at}/${child}`, `${id}_${i}`, full && i === 0, i),
    ]);
  }
  if (rule.type & MAP && rule.rules) {
    const out = [];
    for (const [field, sub] of Object.entries(rule.rules)) {
      if (SKIP.test(field)) continue;
      // Дополнительный элемент: только опознающие поля и очередные значения перечислений.
      if (index > 0 && !NEEDED.has(field) && !(index < (values(sub, field)?.length ?? 0))) continue;
      const node = build(sub, field, `${at}/${field}`, id, full, index);
      if (node !== undefined) out.push([field, node]);
    }
    return out;
  }
  const options = values(rule, name);
  if (options) return options[index % options.length];
  return sample(name, at, id);
}

/** Поля, которые Zabbix допускает только при своём значении `type`. */
function prune(node, seen = {}, isPrototype = false) {
  if (!Array.isArray(node)) return node;
  // Binary бывает только у зависимого элемента.
  if (node.some(([k, v]) => k === 'value_type' && v === 'BINARY')) {
    node = [...node.filter(([k]) => k !== 'type'), ['type', 'DEPENDENT']];
  }
  const type = node.find(([k]) => k === 'type')?.[1] ?? 'ZABBIX_PASSIVE';
  // Обязательные спутники типа: мастер у зависимого, авторизация у HTTP и SSH.
  if (node.some(([k]) => k === 'key')) {
    const has = (name) => node.some(([k]) => k === name);
    if (type === 'DEPENDENT' && !has('master_item'))
      node = [...node, ['master_item', [['key', KEY]]]];
    if (AUTHTYPE[type] && !has('authtype')) node = [...node, ['authtype', '']];
  }
  if (node.some(([k]) => k === 'key') && node.some(([k]) => k === 'name')) {
    const kind = typeof type === 'string' ? type : 'ZABBIX_PASSIVE';
    node = node.filter(([k]) => !ONLY[k] || ONLY[k].includes(kind));
    const set = (name, value) => {
      node = [...node.filter(([k]) => k !== name), [name, value]];
    };
    const key = node.find(([k]) => k === 'key')[1];
    const id = key.match(/\[(.*)\]/)?.[1] ?? '0';
    // У правила обнаружения и элемента ключи не должны совпасть.
    if (KEYS[kind] && key !== KEY)
      set('key', KEYS[kind](key.startsWith('golden.lld') ? `lld${id}` : id));
    if (NO_DELAY.includes(kind)) set('delay', '0');
    if (kind === 'CALCULATED') set('params', NEW_SYNTAX ? `last(//${KEY})` : `last("${KEY}",0)`);
    else if (kind === 'SCRIPT' || kind === 'BROWSER') set('params', 'return 1;');
    else if (ONLY.params.includes(kind)) set('params', 'echo golden');
    if (['SSH', 'TELNET'].includes(kind)) set('username', 'golden');
    if (kind === 'SSH') {
      set('publickey', 'golden.pub');
      set('privatekey', 'golden');
    }
    if (kind === 'TELEMETRY_QUERY') set('query', QUERY);
    if (kind === 'IPMI') set('ipmi_sensor', 'golden');
    if (kind === 'JMX') {
      set('jmx_endpoint', 'service:jmx:rmi:///jndi/rmi://{HOST.CONN}:{HOST.PORT}/jmxrmi');
      set('username', 'golden');
      set('password', 'golden');
    }
    if (kind === 'SNMP_AGENT') set('snmp_oid', '1.3.6.1.2.1.1.1.0');
    if (kind === 'HTTP_AGENT') set('url', 'http://localhost/');
  }
  // Значение макроса Vault – путь `secret:ключ`.
  if (type === 'VAULT') node = node.map(([k, v]) => [k, k === 'value' ? 'secret/golden:key' : v]);
  // Сроки LLD задаются только при режиме «через время».
  if (node.some(([k]) => k === 'enabled_lifetime_type' || k === 'lifetime_type')) {
    const mode = (name) => node.find(([k]) => k === name)?.[1];
    if (mode('enabled_lifetime_type') !== 'DISABLE_AFTER') {
      node = node.filter(([k]) => k !== 'enabled_lifetime');
    }
    if (['DELETE_NEVER', 'DELETE_IMMEDIATELY'].includes(mode('lifetime_type'))) {
      node = node.filter(([k]) => k !== 'lifetime');
    }
    if (mode('lifetime_type') === 'DELETE_IMMEDIATELY') {
      node = node.filter(([k]) => !k.startsWith('enabled_lifetime'));
    }
  }
  // У условий «существует / не существует» значения нет.
  if (node.some(([k, v]) => k === 'operator' && (v === 'EXISTS' || v === 'NOT_EXISTS'))) {
    node = node.filter(([k]) => k !== 'value');
  }
  // Поля, которые API принимает только вместе со своим режимом.
  const mode = (name) => node.find(([k]) => k === name)?.[1];
  if (mode('recovery_mode') !== 'RECOVERY_EXPRESSION') {
    node = node.filter(([k]) => k !== 'recovery_expression');
  } else if (mode('recovery_expression') === undefined) {
    node = [...node, ['recovery_expression', expr(KEY, 1)]];
  }
  if (mode('correlation_mode') === 'TAG_VALUE' && mode('correlation_tag') === undefined) {
    node = [...node, ['correlation_tag', 'golden']];
  }
  if (mode('correlation_mode') !== 'TAG_VALUE')
    node = node.filter(([k]) => k !== 'correlation_tag');
  return (
    node
      .filter(([k]) => !(k === 'master_item' && typeof type === 'string' && type !== 'DEPENDENT'))
      .filter(([k]) => !(k === 'inventory_link' && isPrototype))
      // Предел оси от элемента – только при `ITEM`.
      .filter(
        ([k]) =>
          !/^y(min|max)_item_1$/.test(k) ||
          node.some(([n, v]) => n === k.replace('item', 'type') && v === 'ITEM'),
      )
      .flatMap(([k, v]) => {
        if (k !== 'authtype' || typeof type !== 'string')
          return [[k, prune(v, seen, isPrototype || k === 'item_prototype')]];
        const list = AUTHTYPE[type];
        if (!list) return [];
        // Повторные элементы того же типа перебирают следующие варианты.
        seen[type] = (seen[type] ?? -1) + 1;
        return [[k, list[seen[type] % list.length]]];
      })
  );
}

// Краткие узлы новых схем достраиваются по цепочке 6.0 → 7.0 → версия.
const base = enrich(require('../../schemas/7.0.json'), require('../../schemas/6.0.json'));
const root =
  Number(version) > 6.0 && Number(version) < 7.0
    ? enrich(schema, require('../../schemas/6.0.json')).rules
    : Number(version) > 7.0
      ? enrich(schema, base).rules
      : Number(version) === 7.0
        ? base.rules
        : schema.rules;
// Плагин работает с метриками и триггерами: графики, экраны, дашборды и веб-сценарии не нужны.
const SKIP = /^(graphs|graph_prototypes|screens|dashboards|httptests)$/;
const wanted = ['groups', 'host_groups', 'template_groups', 'templates', 'triggers', 'value_maps'];
const doc = [['version', version]];
for (const field of wanted) {
  if (!root[field]) continue;
  const node = build(root[field], field, field, '0', true, 0);
  if (/groups$/.test(field)) node.length = 1;
  if (field === 'templates') {
    node.length = 1;
    // Шаблон, на который ссылается основной.
    node.push([
      'template',
      [
        ...(Number(version) >= 5.4 ? [['uuid', sample('uuid', 'linked', '0')]] : []),
        ['template', 'Golden linked'],
        ['name', 'Golden linked'],
        ['groups', [['group', [['name', 'Templates/Golden']]]]],
      ],
    ]);
    node.push([
      'template',
      [
        ...(Number(version) >= 5.4 ? [['uuid', sample('uuid', 'extra', '0')]] : []),
        ['template', 'Golden extra'],
        ['name', 'Golden extra'],
        ['groups', [['group', [['name', 'Templates/Golden']]]]],
      ],
    ]);
  }
  if (field === 'value_maps') node.length = 1;
  doc.push([field, prune(node)]);
}

// Зависимости должны указывать на существующий триггер (name + expression).
const BASE = [
  ['name', 'Golden base'],
  ['expression', expr(KEY, 2)],
];
const link = (node) => {
  if (!Array.isArray(node)) return node;
  return node.map(([k, v]) => [k, k === 'dependencies' ? [['dependency', BASE]] : link(v)]);
};
for (const entry of doc) entry[1] = link(entry[1]);
doc.find(([k]) => k === 'triggers')[1].push(['trigger', BASE]);

const template = root.templates.rules.template.rules;
const typesOf = (rule) => Object.values(rule.rules.preprocessing.rules.step.rules.type.in);
const stepTypes = typesOf(template.items.rules.item);
// У правила обнаружения набор шагов свой.
const lldTypes = typesOf(template.discovery_rules.rules.discovery_rule);
let filled = 0;
const steps = (node, owner) => {
  if (!Array.isArray(node)) return node;
  return node.map(([k, v]) => {
    if (k !== 'preprocessing') return [k, steps(v, k)];
    if (owner === 'discovery_rule') return [k, preprocessing(lldTypes, false)];
    // Первые два элемента получают полные наборы, остальные – по одному шагу.
    const n = filled++;
    return [k, preprocessing(stepTypes, n === 1).slice(0, n < 2 ? undefined : 1)];
  });
};
for (const entry of doc) entry[1] = steps(entry[1], entry[0]);

// Настройки операции override зависят от объекта (`popup.lldoperation`).
const operation = (object, ...rest) => [
  'operation',
  [['operationobject', object], ['operator', 'LIKE'], ['value', 'golden'], ...rest],
];
const OPERATIONS = [
  operation(
    'ITEM_PROTOTYPE',
    ['status', 'ENABLED'],
    ['discover', 'DISCOVER'],
    ['delay', '5m'],
    ['history', '7d'],
    ['trends', '30d'],
  ),
  operation(
    'TRIGGER_PROTOTYPE',
    ['status', 'DISABLED'],
    ['discover', 'NO_DISCOVER'],
    ['severity', 'HIGH'],
    [
      'tags',
      [
        [
          'tag',
          [
            ['tag', 'golden'],
            ['value', 'yes'],
          ],
        ],
      ],
    ],
  ),
  operation(
    'HOST_PROTOTYPE',
    ['status', 'ENABLED'],
    ['discover', 'DISCOVER'],
    ['templates', [['template', [['name', 'Golden linked']]]]],
    ['inventory_mode', 'MANUAL'],
  ),
];
const operations = (node) =>
  Array.isArray(node)
    ? node.map(([k, v]) => [k, k === 'operations' ? OPERATIONS : operations(v)])
    : node;
for (const entry of doc) entry[1] = operations(entry[1]);

// Триггер-прототип обязан ссылаться на прототип элемента своего правила.
const ref = (key) => (NEW_SYNTAX ? `/${HOST}/${key})` : `{${HOST}:${key}.`);
const retarget = (node, key) => {
  if (typeof node === 'string') return node.split(ref(KEY)).join(ref(key));
  if (!Array.isArray(node)) return node;
  return node.map(([k, v]) => [k, k === 'dependencies' ? v : retarget(v, key)]);
};
const get = (node, name) => (Array.isArray(node) ? node.find(([k]) => k === name)?.[1] : undefined);
const prototypes = (node) => {
  if (!Array.isArray(node)) return node;
  const proto = get(get(get(node, 'item_prototypes'), 'item_prototype'), 'key');
  return node.map(([k, v]) => [
    k,
    proto && (k === 'item_prototypes' || k === 'trigger_prototypes')
      ? retarget(v, proto)
      : prototypes(v),
  ]);
};
for (const entry of doc) entry[1] = prototypes(entry[1]);

// С 6.0 значение маппинга зависит от его типа; у DEFAULT значения нет.
const MAPPINGS = [
  [null, '1'],
  ['GREATER_OR_EQUAL', '10'],
  ['LESS_OR_EQUAL', '0'],
  ['IN_RANGE', '2-5'],
  ['REGEXP', '^a'],
  ['DEFAULT', null],
].map(([type, value], i) => [
  'mapping',
  [...(type ? [['type', type]] : []), ...(value ? [['value', value]] : []), ['newvalue', `v${i}`]],
]);
const mappings = (node) =>
  Array.isArray(node)
    ? node.map(([k, v]) => [k, k === 'mappings' && Number(version) >= 5.4 ? MAPPINGS : mappings(v)])
    : node;
for (const entry of doc) entry[1] = mappings(entry[1]);

// 5.2: импорт отвергает `inventory_mode` у прототипа хоста, хотя в схеме он есть.
const without52 = (node) =>
  Array.isArray(node)
    ? node.map(([k, v]) => [
        k,
        k === 'host_prototype' ? v.filter(([n]) => n !== 'inventory_mode') : without52(v),
      ])
    : node;
if (version === '5.2') for (const entry of doc) entry[1] = without52(entry[1]);

// Запасные триггер и группа: тест добавления ссылается на существующие объекты.
doc
  .find(([k]) => k === 'triggers')[1]
  .push([
    'trigger',
    [
      ['name', 'Golden extra'],
      ['expression', expr(KEY, 3)],
    ],
  ]);
for (const [section, list] of doc) {
  if (!/groups$/.test(section)) continue;
  const [tag, group] = list[0];
  list.push([
    tag,
    group.map(([k, v]) => [
      k,
      k === 'name' ? 'Templates/Extra' : k === 'uuid' ? sample('uuid', section, 'extra') : v,
    ]),
  ]);
}

// Промежуточный зависимый элемент шаблона: через него от мастера зависит правило.
const field = (node, name) => node.find(([k]) => k === name)?.[1];
const middle = field(doc.find(([k]) => k === 'templates')[1][0][1], 'items')
  .map(([, item]) => item)
  .find((item) => field(item, 'type') === 'DEPENDENT' && field(item, 'key') !== KEY);
const via = [['key', field(middle, 'key')]];
// Каскад удаления: зависимое правило с зависимым прототипом от того же мастера.
// Удаление мастера снимает и правило, и (вложенно) его прототип.
const chain = (node) => {
  if (!Array.isArray(node)) return node;
  return node.map(([k, v]) => {
    const dependent =
      k === 'discovery_rule' && v.some(([n, t]) => n === 'type' && t === 'DEPENDENT');
    if (!dependent) return [k, chain(v)];
    const uuid =
      Number(version) >= 5.4 ? [['uuid', sample('uuid', 'chain', String(v.length))]] : [];
    const prototype = [
      ...uuid,
      ['name', 'Golden chain'],
      ['type', 'DEPENDENT'],
      ['key', 'golden.chain[{#GOLDEN}]'],
      ['delay', '0'],
      ['master_item', [['key', KEY]]],
    ];
    const rest = v
      .filter(([n]) => n !== 'item_prototypes')
      .map(([n, t]) => [n, n === 'master_item' ? via : t]);
    return [k, [...rest, ['item_prototypes', [['item_prototype', prototype]]]]];
  });
};
for (const entry of doc) entry[1] = chain(entry[1]);

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const xml = (entries, pad) =>
  entries
    .map(([tag, v]) =>
      Array.isArray(v)
        ? `${pad}<${tag}>\n${xml(v, `${pad}    `)}${pad}</${tag}>\n`
        : `${pad}<${tag}>${esc(v)}</${tag}>\n`,
    )
    .join('');
const dir = path.join(__dirname, version);
fs.mkdirSync(dir, { recursive: true });
fs.writeFileSync(
  path.join(dir, 'template.xml'),
  `<?xml version="1.0" encoding="UTF-8"?>\n<zabbix_export>\n${xml(doc, '    ')}</zabbix_export>\n`,
);
