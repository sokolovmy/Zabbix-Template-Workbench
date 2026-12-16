import { describe, expect, it, vi } from 'vitest';
import type {
  HookApi,
  Rule,
  ValidateContext,
  ValueMapNode,
  ValueNode,
  ValueScalar,
} from '../../docs/contracts/diagnostics';
import { XML } from '../../docs/contracts/diagnostics';
import { validateRules } from '../../src/core/rules/engine';
import { V2_VERSIONS, V3_VERSIONS, schemaHookIds, schemaHooks } from '../../src/core/schema/hooks';
import { getMapElementsExtendedRules, requiredMapElement } from '../../src/core/schema/hooks/maps';
import {
  getMediaTypeParametersExtendedRules,
  getMediaTypeParametersExtendedRules50,
} from '../../src/core/schema/hooks/media';
import {
  getWidgetFieldValueExtendedRules52,
  getWidgetFieldValueExtendedRules70,
  getWidgetFieldValueExtendedRules80,
} from '../../src/core/schema/hooks/dashboards';
import {
  getYMaxItemExtendedRules,
  getYMinItemExtendedRules,
  validateGraphItems,
} from '../../src/core/schema/hooks/graphs';
import { transformZero2Array } from '../../src/core/schema/hooks/http';
import {
  getAuthTypeExtendedRules50,
  getAuthTypeExtendedRules52,
  itemFilterImport,
} from '../../src/core/schema/hooks/items';
import { validateDateTime } from '../../src/core/schema/hooks/datetime';
import { defaultPreprocErrHandler } from '../../src/core/schema/hooks/preprocessing';
import { checkSchemaHooks } from '../../scripts/check-schema-hooks';

const s = (value: ValueScalar): ValueNode => ({ kind: 'scalar', value, range: null });
const mapNode = (...pairs: [string, ValueNode][]): ValueMapNode => {
  const entries = new Map(pairs);
  return { kind: 'map', range: null, entries, keys: [...entries.keys()] };
};
const map = (...pairs: [string, ValueNode][]): ValueNode => mapNode(...pairs);
const list = (...items: ValueNode[]): ValueNode => ({ kind: 'list', range: null, items });

const ctx = (over: Partial<ValidateContext> = {}): ValidateContext => ({
  format: 'yaml',
  strict: true,
  preview: true,
  ...over,
});

const texts = (r: ReturnType<typeof validateRules>) =>
  r.diagnostics.filter((d) => d.severity === 'error').map((d) => d.message);

const silentApi: HookApi = { validate: () => {}, error: () => {} };

describe('партия id (карточка V2: 18 уникальных на b5fc315)', () => {
  it('объединение реестров 7.0+ даёт ровно эти 18 идентификаторов', () => {
    const all = new Set<string>();
    for (const v of V2_VERSIONS) for (const id of schemaHookIds(v)) all.add(id);
    expect(all.size).toBe(18);
    expect([...all].sort()).toEqual(
      [
        'closure@46751fb4',
        'closure@4a826d1b',
        'closure@828256eb',
        'getMapElementsExtendedRules@0d220f88',
        'getMediaTypeParametersExtendedRules@94741f66',
        'getWidgetFieldValueExtendedRules@242d0223',
        'getWidgetFieldValueExtendedRules@bec0c34e',
        'getYMaxItemExtendedRules@3a531454',
        'getYMinItemExtendedRules@0573ecdc',
        'requiredMapElement@63718f63',
        'transformZero2Array@1628f4d1',
        'validateGraphItems@ab117a21',
        'validateHttpPosts@a3d1deb6',
        'validateMapElements@61e34327',
        'validateMediaTypeParameters@6a900ba3',
        'validateWidgetFieldValue@53163e02',
        'validateYMaxItem@3c417e28',
        'validateYMinItem@a79c83f9',
      ].sort(),
    );
  });
});

describe('партия id (карточка V3: 27 уникальных в схемах 5.0–6.4)', () => {
  it('объединение реестров 5.0–6.4 покрывает все id схем (+2 замыкания 7.4)', () => {
    const all = new Set<string>();
    for (const v of V3_VERSIONS) for (const id of schemaHookIds(v)) all.add(id);
    expect(all.size).toBe(29);
    expect([...all].sort()).toEqual(
      [
        'closure@46751fb4',
        'closure@4a826d1b',
        'closure@828256eb',
        'defaultPreprocErrHandler@d04df5ec',
        'getAuthTypeExtendedRules@49430f01',
        'getAuthTypeExtendedRules@93271566',
        'getMapElementsExtendedRules@0d220f88',
        'getMediaTypeParametersExtendedRules@28092d72',
        'getMediaTypeParametersExtendedRules@94741f66',
        'getWidgetFieldValueExtendedRules@fd74ab68',
        'getYMaxItemExtendedRules@3a531454',
        'getYMinItemExtendedRules@0573ecdc',
        'itemFilterImport@7faef8bc',
        'requiredMapElement@63718f63',
        'transformZero2Array@1628f4d1',
        'validateAuthType@3feefadf',
        'validateDateTime@30cd2fc6',
        'validateGraphItems@ab117a21',
        'validateHttpPosts@a3d1deb6',
        'validateMapElements@61e34327',
        'validateMasterItem@f48ae765',
        'validateMediaTypeParameters@6a900ba3',
        'validatePreprocErrHandler@02499152',
        'validateScreenItemResource@ad714ed7',
        'validateWidgetFieldValue@53163e02',
        'validateYMaxItem@3c417e28',
        'validateYMaxItem@c2a0013f',
        'validateYMinItem@a79c83f9',
        'validateYMinItem@b28cfd46',
      ].sort(),
    );
  });

  it('версионность реестра: id 5.0–6.4 не известны для 7.0+, widget-строители различаются', () => {
    const r50 = schemaHooks('5.0');
    expect(r50.has('validateScreenItemResource@ad714ed7')).toBe(true);
    expect(r50.has('validatePreprocErrHandler@02499152')).toBe(false);
    expect(r50.has('getAuthTypeExtendedRules@49430f01')).toBe(true);
    expect(r50.has('getAuthTypeExtendedRules@93271566')).toBe(false);
    const r64 = schemaHooks('6.4');
    expect(r64.has('validateDateTime@30cd2fc6')).toBe(false);
    expect(r64.has('validatePreprocErrHandler@02499152')).toBe(true);
    expect(r64.has('getWidgetFieldValueExtendedRules@fd74ab68')).toBe(true);
    const r70 = schemaHooks('7.0');
    expect(r70.has('validateDateTime@30cd2fc6')).toBe(false);
    expect(r70.has('getWidgetFieldValueExtendedRules@fd74ab68')).toBe(false);
    expect(r70.has('getWidgetFieldValueExtendedRules@bec0c34e')).toBe(true);
  });
});

describe('гейт сборки (неизвестный идентификатор роняет сборку)', () => {
  it('npm run build: все $fn схем 5.0–8.2 известны реестру (exit 0)', () => {
    const prev = process.exitCode;
    process.exitCode = 0;
    checkSchemaHooks(process.cwd());
    expect(process.exitCode).toBe(0);
    process.exitCode = prev;
  });
});

describe('transformZero2Array@1628f4d1 (preprocessor)', () => {
  it("строка '0' -> [], остальное без изменений (=== как в PHP)", () => {
    expect(transformZero2Array(s('0'), null, '/x', silentApi)).toEqual({
      kind: 'list',
      items: [],
      range: null,
    });
    for (const v of ['1', '0 ', 0, true] as ValueScalar[]) {
      expect(transformZero2Array(s(v), null, '/x', silentApi)).toEqual(s(v));
    }
  });
  it('e2e ymin_item_1: предпроцессор спасает "0", int 0 – ошибка массива', () => {
    const rule: Rule = {
      type: 0,
      preprocessor: { $fn: 'transformZero2Array@1628f4d1' },
      ex_validate: { $fn: 'validateYMinItem@a79c83f9' },
    };
    const h = schemaHooks('7.0');
    expect(validateRules(rule, s('0'), '/g/ymin_item_1', ctx({ hooks: h })).diagnostics).toEqual(
      [],
    );
    expect(texts(validateRules(rule, s(0), '/g/ymin_item_1', ctx({ hooks: h })))).toEqual([
      'Invalid tag "/g/ymin_item_1": an array is expected.',
    ]);
  });
});

describe('requiredMapElement@63718f63 (ex_required)', () => {
  it('элементы обязательны для int-типов 0..3 (числа, строки; true==1 как в PHP)', () => {
    for (const t of [0, 1, 2, 3, '0', '2', '3', true] as ValueScalar[]) {
      expect(requiredMapElement(mapNode(['elementtype', s(t)])), String(t)).toBe(true);
    }
    for (const t of [4, '4', 'HOST', '', null, false, '1e1'] as ValueScalar[]) {
      expect(requiredMapElement(mapNode(['elementtype', s(t)])), String(t)).toBe(false);
    }
    expect(requiredMapElement(mapNode())).toBe(false);
  });
});

describe('getMapElementsExtendedRules@0d220f88 (ex_rules)', () => {
  const element = (r: Rule) =>
    (r.rules as Record<string, Rule>).element.rules as Record<string, Rule>;
  it('HOST->host; MAP/HOST_GROUP->name; TRIGGER->3 тега; IMAGE/default->пусто', () => {
    expect(element(getMapElementsExtendedRules(mapNode(['elementtype', s('0')])))).toEqual({
      host: { type: XML.STRING | XML.REQUIRED },
    });
    expect(
      Object.keys(element(getMapElementsExtendedRules(mapNode(['elementtype', s(1)])))),
    ).toEqual(['name']);
    expect(
      Object.keys(element(getMapElementsExtendedRules(mapNode(['elementtype', s(3)])))),
    ).toEqual(['name']);
    expect(
      Object.keys(element(getMapElementsExtendedRules(mapNode(['elementtype', s(2)])))),
    ).toEqual(['description', 'expression', 'recovery_expression']);
    for (const data of [
      mapNode(['elementtype', s(4)]),
      mapNode(['elementtype', s('HOST')]),
      mapNode(),
    ]) {
      expect(getMapElementsExtendedRules(data)).toEqual({ type: XML.ARRAY, rules: {} });
    }
  });
});

describe('validateMapElements@61e34327 (ex_validate, e2e)', () => {
  const selement: Rule = {
    type: XML.ARRAY,
    rules: {
      elementtype: { type: XML.STRING | XML.REQUIRED },
      elements: {
        type: 0,
        ex_required: { $fn: 'requiredMapElement@63718f63' },
        ex_validate: { $fn: 'validateMapElements@61e34327' },
      },
    },
  };
  const h = schemaHooks('7.0');
  // `elementtype` без `in`: в файле – кавычированное число (PHP is_string его требует).
  it('TRIGGER: вложенные ошибки идут из doValidate хука', () => {
    const data = map(['elementtype', s('2')], ['elements', list(map(['description', s('d')]))]);
    expect(texts(validateRules(selement, data, '/s', ctx({ hooks: h })))).toEqual([
      'Invalid tag "/s/elements/element(1)": the tag "expression" is missing.',
      'Invalid tag "/s/elements/element(1)": the tag "recovery_expression" is missing.',
    ]);
  });
  it('HOST без elements: ex_required даёт missing; IMAGE – нет', () => {
    expect(
      texts(validateRules(selement, map(['elementtype', s('0')]), '/s', ctx({ hooks: h }))),
    ).toEqual(['Invalid tag "/s": the tag "elements" is missing.']);
    expect(
      validateRules(selement, map(['elementtype', s('4')]), '/s', ctx({ hooks: h })).diagnostics,
    ).toEqual([]);
  });
});

describe('validateGraphItems@ab117a21 (ex_validate)', () => {
  it('пустые graph_items – сообщение missing-tag от имени хука', () => {
    const error = vi.fn();
    validateGraphItems(list(), null, '/g/graph_items', { validate: () => {}, error });
    expect(error).toHaveBeenCalledWith(
      '/g/graph_items',
      'the tag "graph_item" is missing',
      'missing-tag',
      'graph_item',
    );
    expect(validateGraphItems(list(map()), null, '/g', silentApi)).toBeTruthy();
  });
  it('e2e через движок: пустой индексный массив ловит ошибку хука', () => {
    const rule: Rule = {
      type: XML.INDEXED_ARRAY | XML.REQUIRED,
      prefix: 'graph_item',
      ex_validate: { $fn: 'validateGraphItems@ab117a21' },
      rules: { graph_item: { type: XML.ARRAY, rules: { sortorder: { type: XML.STRING } } } },
    };
    const h = schemaHooks('8.2');
    expect(
      texts(validateRules(rule, map(), '/g/graph_items', ctx({ format: 'xml', hooks: h }))),
    ).toEqual(['Invalid tag "/g/graph_items": the tag "graph_item" is missing.']);
    expect(
      validateRules(
        rule,
        map(['graph_item', map(['sortorder', s('1')])]),
        '/g/graph_items',
        ctx({ format: 'xml', hooks: h }),
      ).diagnostics,
    ).toEqual([]);
  });
});

describe('ymin/ymax item (строители и ex_validate 6.2)', () => {
  const hostKey = ['host', 'key'];
  it('ITEM/2 включает host+key REQUIRED, иначе пусто', () => {
    const keys = (r: Rule) => Object.keys((r.rules ?? {}) as Record<string, Rule>);
    expect(keys(getYMinItemExtendedRules(mapNode(['ymin_type_1', s('ITEM')])))).toEqual(hostKey);
    expect(keys(getYMinItemExtendedRules(mapNode(['ymin_type_1', s(2)])))).toEqual(hostKey);
    expect(keys(getYMaxItemExtendedRules(mapNode(['ymax_type_1', s('ITEM')])))).toEqual(hostKey);
    expect(getYMinItemExtendedRules(mapNode())).toEqual({ type: XML.ARRAY, rules: {} });
    expect(getYMaxItemExtendedRules(mapNode(['ymax_type_1', s('FIXED')]))).toEqual({
      type: XML.ARRAY,
      rules: {},
    });
  });
  it('e2e: graph с ymin_type_1 ITEM требует host/key в ymin_item_1', () => {
    const graph: Rule = {
      type: XML.ARRAY,
      check_unexpected: false,
      rules: {
        ymin_item_1: { type: 0, ex_validate: { $fn: 'validateYMinItem@a79c83f9' } },
      },
    };
    const data = map(['ymin_type_1', s('ITEM')], ['ymin_item_1', map(['host', s('h')])]);
    expect(texts(validateRules(graph, data, '/g', ctx({ hooks: schemaHooks('7.0') })))).toEqual([
      'Invalid tag "/g/ymin_item_1": the tag "key" is missing.',
    ]);
  });
  it('e2e ymax CALCULATED – пустые правила, но unexpected тег внутри виден', () => {
    const graph: Rule = {
      type: XML.ARRAY,
      check_unexpected: false,
      rules: {
        ymax_item_1: { type: 0, ex_validate: { $fn: 'validateYMaxItem@3c417e28' } },
      },
    };
    const data = map(['ymax_type_1', s('CALCULATED')], ['ymax_item_1', map(['zz', s('1')])]);
    expect(texts(validateRules(graph, data, '/g', ctx({ hooks: schemaHooks('7.0') })))).toEqual([
      'Invalid tag "/g/ymax_item_1": unexpected tag "zz".',
    ]);
  });
});

describe('validateHttpPosts@a3d1deb6 (ex_validate posts)', () => {
  const step: Rule = {
    type: XML.ARRAY,
    check_unexpected: false,
    rules: { posts: { type: 0, ex_validate: { $fn: 'validateHttpPosts@a3d1deb6' } } },
  };
  const h = schemaHooks('7.0');
  it('строка проходит; списку пар нужны name и value', () => {
    expect(
      validateRules(step, map(['posts', s('a=b&c=d')]), '/s', ctx({ hooks: h })).diagnostics,
    ).toEqual([]);
    expect(
      texts(
        validateRules(step, map(['posts', list(map(['name', s('a')]))]), '/s', ctx({ hooks: h })),
      ),
    ).toEqual(['Invalid tag "/s/posts/post_field(1)": the tag "value" is missing.']);
    expect(
      texts(
        validateRules(
          step,
          map(['posts', list(map(['name', s('a')], ['value', s('b')]))]),
          '/s',
          ctx({ hooks: h }),
        ),
      ),
    ).toEqual([]);
  });
});

describe('media parameters@6a900ba3/@94741f66', () => {
  it('строитель: SCRIPT/1 -> sortorder, WEBHOOK/4 -> name, иначе пусто', () => {
    const keys = (t: ValueScalar) =>
      Object.keys(
        (getMediaTypeParametersExtendedRules(mapNode(['type', s(t)])).rules as Record<string, Rule>)
          .parameter.rules as Record<string, Rule>,
      );
    expect(keys('SCRIPT')).toEqual(['sortorder', 'value']);
    expect(keys(1)).toEqual(['sortorder', 'value']);
    expect(keys('WEBHOOK')).toEqual(['name', 'value']);
    expect(keys(4)).toEqual(['name', 'value']);
    for (const t of ['EMAIL', 0, ''] as ValueScalar[]) {
      expect(getMediaTypeParametersExtendedRules(mapNode(['type', s(t)]))).toEqual({
        type: XML.ARRAY,
        rules: {},
      });
    }
    expect(getMediaTypeParametersExtendedRules(mapNode())).toEqual({
      type: XML.ARRAY,
      rules: {},
    });
  });
  it('e2e: SCRIPT требует sortorder, value не обязателен', () => {
    const mt: Rule = {
      type: XML.ARRAY,
      rules: {
        type: { type: XML.STRING },
        parameters: {
          type: 0,
          ex_validate: { $fn: 'validateMediaTypeParameters@6a900ba3' },
        },
      },
    };
    const data = map(['type', s('SCRIPT')], ['parameters', list(map(['sortorder', s('1')]))]);
    expect(validateRules(mt, data, '/m', ctx({ hooks: schemaHooks('7.4') })).diagnostics).toEqual(
      [],
    );
    const broken = map(['type', s('SCRIPT')], ['parameters', list(map())]);
    expect(texts(validateRules(mt, broken, '/m', ctx({ hooks: schemaHooks('7.4') })))).toEqual([
      'Invalid tag "/m/parameters/parameter(1)": the tag "sortorder" is missing.',
    ]);
  });
});

describe('dashboards value@53163e02 (строители 7.0 vs 8.0)', () => {
  const field = (t: ValueScalar): ValueMapNode => mapNode(['type', s(t)]);
  const keys = (r: Rule) => Object.keys((r.rules ?? {}) as Record<string, Rule>);
  it('ITEM->host+key, GRAPH->host+name, USER->username, GROUP только в 8.0', () => {
    expect(keys(getWidgetFieldValueExtendedRules70(field('HOST')))).toEqual(['host']);
    expect(keys(getWidgetFieldValueExtendedRules70(field('ITEM')))).toEqual(['host', 'key']);
    expect(keys(getWidgetFieldValueExtendedRules70(field('ITEM_PROTOTYPE')))).toEqual([
      'host',
      'key',
    ]);
    expect(keys(getWidgetFieldValueExtendedRules70(field('GRAPH')))).toEqual(['host', 'name']);
    expect(keys(getWidgetFieldValueExtendedRules70(field('GRAPH_PROTOTYPE')))).toEqual([
      'host',
      'name',
    ]);
    for (const t of ['MAP', 'SERVICE', 'SLA', 'ACTION', 'MEDIA_TYPE'] as ValueScalar[]) {
      expect(keys(getWidgetFieldValueExtendedRules70(field(t)))).toEqual(['name']);
    }
    expect(keys(getWidgetFieldValueExtendedRules70(field('USER')))).toEqual(['username']);
    expect(getWidgetFieldValueExtendedRules70(field('GROUP'))).toEqual({
      type: XML.STRING | XML.REQUIRED,
    });
    expect(keys(getWidgetFieldValueExtendedRules80(field('GROUP')))).toEqual(['name']);
    expect(getWidgetFieldValueExtendedRules80(field('STRING'))).toEqual({
      type: XML.STRING | XML.REQUIRED,
    });
    expect(keys(getWidgetFieldValueExtendedRules80(field(4)))).toEqual(['host', 'key']);
    expect(keys(getWidgetFieldValueExtendedRules80(field(2)))).toEqual(['name']);
  });
  it('e2e: value поля GROUP в 7.4 – строка, в 8.2 – карта с name', () => {
    const fieldRule: Rule = {
      type: XML.ARRAY,
      rules: {
        type: { type: XML.STRING },
        value: { type: XML.REQUIRED, ex_validate: { $fn: 'validateWidgetFieldValue@53163e02' } },
      },
    };
    const data = map(['type', s('GROUP')], ['value', map(['name', s('g')])]);
    expect(texts(validateRules(fieldRule, data, '/f', ctx({ hooks: schemaHooks('7.4') })))).toEqual(
      ['Invalid tag "/f/value": a character string is expected.'],
    );
    expect(
      validateRules(fieldRule, data, '/f', ctx({ hooks: schemaHooks('8.2') })).diagnostics,
    ).toEqual([]);
    expect(
      texts(
        validateRules(
          fieldRule,
          map(['type', s('GROUP')], ['value', map()]),
          '/f',
          ctx({ hooks: schemaHooks('8.2') }),
        ),
      ),
    ).toEqual(['Invalid tag "/f/value": the tag "name" is missing.']);
  });
});

describe('замыкания if (items)', () => {
  const item: Rule = {
    type: XML.ARRAY,
    check_unexpected: false,
    rules: {
      key: { type: XML.STRING },
      delay: {
        type: XML.MULTIPLE,
        rules: [
          { if: { $fn: 'closure@4a826d1b' }, type: XML.STRING, default: '1m' },
          { else: true, type: XML.IGNORE_TAG },
        ],
      },
    },
  };
  it('не mqtt.get – delay обязан быть строкой; mqtt.get – игнор', () => {
    const h = schemaHooks('7.0');
    expect(
      texts(
        validateRules(item, map(['key', s('cpu.load')], ['delay', s(5)]), '/i', ctx({ hooks: h })),
      ),
    ).toEqual(['Invalid tag "/i/delay": a character string is expected.']);
    expect(
      validateRules(item, map(['key', s('mqtt.get[t]')], ['delay', s(5)]), '/i', ctx({ hooks: h }))
        .diagnostics,
    ).toEqual([]);
  });
  it('parent_discovery_rule/discover: ветка срабатывает только при наличии тега', () => {
    const dr: Rule = {
      type: XML.ARRAY,
      check_unexpected: false,
      rules: {
        parent_discovery_rule: {
          type: XML.MULTIPLE,
          rules: [
            {
              if: { $fn: 'closure@46751fb4' },
              type: XML.ARRAY,
              rules: { key: { type: XML.STRING | XML.REQUIRED } },
            },
            { else: true, type: XML.IGNORE_TAG },
          ],
        },
        discover: {
          type: XML.MULTIPLE,
          rules: [
            {
              if: { $fn: 'closure@828256eb' },
              type: XML.STRING,
              default: 0,
              in: { '0': 'DISCOVER', '1': 'NO_DISCOVER' },
            },
            { else: true, type: XML.IGNORE_TAG },
          ],
        },
      },
    };
    const h = schemaHooks('7.4');
    expect(
      texts(validateRules(dr, map(['parent_discovery_rule', map()]), '/d', ctx({ hooks: h }))),
    ).toEqual(['Invalid tag "/d/parent_discovery_rule": the tag "key" is missing.']);
    expect(validateRules(dr, map(), '/d', ctx({ hooks: h })).diagnostics).toEqual([]);
    // один и тот же порт на два id (46751fb4/828256eb): discover тоже берёт ветку 1
    expect(
      validateRules(
        dr,
        map(['parent_discovery_rule', map(['key', s('k')])], ['discover', s('DISCOVER')]),
        '/d',
        ctx({ hooks: h }),
      ).diagnostics,
    ).toEqual([]);
  });
});

describe('реестр по версиям', () => {
  it('ex_rules-id widget-строителя различаются 7.x и 8.x; unknown-hook для чужого', () => {
    const r80 = schemaHooks('8.0');
    expect(r80.has('getWidgetFieldValueExtendedRules@242d0223')).toBe(true);
    expect(r80.has('getWidgetFieldValueExtendedRules@bec0c34e')).toBe(false);
    expect(r80.has('validateWidgetFieldValue@53163e02')).toBe(true);
    const r70 = schemaHooks('7.0');
    expect(r70.has('getWidgetFieldValueExtendedRules@bec0c34e')).toBe(true);
    expect(r70.has('getWidgetFieldValueExtendedRules@242d0223')).toBe(false);
    expect(r70.has('что-то-неизвестное@deadbeef')).toBe(false);
    expect(r70.call('что-то-неизвестное@deadbeef', s('1'), null, '/p', silentApi)).toBeNull();
    expect(r70.predicate('нет-такого@1', mapNode(), null, '/p', silentApi)).toBeNull();
  });
});

describe('validateDateTime@30cd2fc6 (ex_validate date)', () => {
  const rule: Rule = { type: XML.STRING, ex_validate: { $fn: 'validateDateTime@30cd2fc6' } };
  const h = schemaHooks('6.0');
  it('валидный формат проходит; неверный – date-format', () => {
    expect(
      validateRules(rule, s('2024-05-13T13:55:05Z'), '/zabbix_export/date', ctx({ hooks: h }))
        .diagnostics,
    ).toEqual([]);
    const r = validateRules(
      rule,
      s('2024-13-05T13:55:05Z'),
      '/zabbix_export/date',
      ctx({ hooks: h }),
    );
    expect(r.diagnostics.map((d) => d.code)).toEqual(['date-format']);
    expect(texts(r)).toEqual([
      'Invalid tag "/zabbix_export/date": "YYYY-MM-DDThh:mm:ssZ" is expected.',
    ]);
  });
  it('не-строка: ошибку дал тип, хук формат не проверяет (PHP бросает раньше)', () => {
    expect(texts(validateRules(rule, s(2024), '/zabbix_export/date', ctx({ hooks: h })))).toEqual([
      'Invalid tag "/zabbix_export/date": a character string is expected.',
    ]);
  });
});

describe('validateAuthType@3feefadf и строители authtype', () => {
  it('5.0: SSH -> PASSWORD/PUBLIC_KEY; иначе NONE..KERBEROS; 5.2 добавляет DIGEST', () => {
    expect(getAuthTypeExtendedRules50(mapNode(['type', s('SSH')]))).toEqual({
      type: XML.STRING,
      default: 0,
      in: { '0': 'PASSWORD', '1': 'PUBLIC_KEY' },
    });
    expect(getAuthTypeExtendedRules50(mapNode(['type', s(13)]))).toEqual(
      getAuthTypeExtendedRules50(mapNode(['type', s('SSH')])),
    );
    expect(getAuthTypeExtendedRules50(mapNode(['type', s('BASIC')]))).toEqual({
      type: XML.STRING,
      default: 0,
      in: { '0': 'NONE', '1': 'BASIC', '2': 'NTLM', '3': 'KERBEROS' },
    });
    // Нет тега type – ветка по умолчанию (array_key_exists).
    expect(getAuthTypeExtendedRules50(mapNode())).toEqual(
      getAuthTypeExtendedRules50(mapNode(['type', s('NONE')])),
    );
    expect(getAuthTypeExtendedRules52(mapNode(['type', s('DIGEST')]))).toEqual({
      type: XML.STRING,
      default: 0,
      in: { '0': 'NONE', '1': 'BASIC', '2': 'NTLM', '3': 'KERBEROS', '4': 'DIGEST' },
    });
    expect(getAuthTypeExtendedRules52(mapNode(['type', s('SSH')]))).toEqual(
      getAuthTypeExtendedRules50(mapNode(['type', s('SSH')])),
    );
  });
  it('e2e: SSH требует PASSWORD/PUBLIC_KEY; DIGEST – только 5.2+', () => {
    const item: Rule = {
      type: XML.ARRAY,
      check_unexpected: false,
      rules: {
        type: { type: XML.STRING },
        authtype: { type: 0, ex_validate: { $fn: 'validateAuthType@3feefadf' } },
      },
    };
    const h52 = schemaHooks('5.2');
    expect(
      validateRules(
        item,
        map(['type', s('SSH')], ['authtype', s('PUBLIC_KEY')]),
        '/i',
        ctx({ hooks: h52 }),
      ).diagnostics,
    ).toEqual([]);
    expect(
      texts(
        validateRules(
          item,
          map(['type', s('SSH')], ['authtype', s('DIGEST')]),
          '/i',
          ctx({ hooks: h52 }),
        ),
      ),
    ).toEqual(['Invalid tag "/i/authtype": unexpected constant "DIGEST".']);
    expect(
      texts(
        validateRules(
          item,
          map(['type', s('BASIC')], ['authtype', s('DIGEST')]),
          '/i',
          ctx({ hooks: schemaHooks('5.0') }),
        ),
      ),
    ).toEqual(['Invalid tag "/i/authtype": unexpected constant "DIGEST".']);
  });
});

describe('validateMasterItem@f48ae765 (ex_validate master_item)', () => {
  const item: Rule = {
    type: XML.ARRAY,
    check_unexpected: false,
    rules: {
      type: { type: XML.STRING },
      master_item: { type: 0, ex_validate: { $fn: 'validateMasterItem@f48ae765' } },
    },
  };
  const h = schemaHooks('6.0');
  it('key обязателен только при числовом типе 18 (данные после конвертации)', () => {
    // Имя DEPENDENT в файле != 18 (PHP 8): key не обязателен.
    expect(
      validateRules(
        item,
        map(['type', s('DEPENDENT')], ['master_item', map()]),
        '/i',
        ctx({ hooks: h }),
      ).diagnostics,
    ).toEqual([]);
    expect(
      texts(
        validateRules(
          item,
          map(['type', s('18')], ['master_item', map()]),
          '/i',
          ctx({ hooks: h }),
        ),
      ),
    ).toEqual(['Invalid tag "/i/master_item": the tag "key" is missing.']);
    expect(
      validateRules(
        item,
        map(['type', s('18')], ['master_item', map(['key', s('k')])]),
        '/i',
        ctx({ hooks: h }),
      ).diagnostics,
    ).toEqual([]);
  });
  it('лишний тег внутри master_item виден (check_unexpected по умолчанию)', () => {
    expect(
      texts(
        validateRules(
          item,
          map(['type', s('SSH')], ['master_item', map(['zz', s('1')])]),
          '/i',
          ctx({ hooks: h }),
        ),
      ),
    ).toEqual(['Invalid tag "/i/master_item": unexpected tag "zz".']);
  });
});

describe('itemFilterImport@7faef8bc (import filter)', () => {
  it('без filter – дефолтная карта; с filter – возвращается filter', () => {
    expect(itemFilterImport(mapNode(['key', s('k')]))).toEqual({
      kind: 'map',
      range: null,
      entries: new Map([
        ['conditions', { kind: 'scalar', value: '', range: null }],
        ['evaltype', { kind: 'scalar', value: 'AND_OR', range: null }],
        ['formula', { kind: 'scalar', value: '', range: null }],
      ]),
      keys: ['conditions', 'evaltype', 'formula'],
    });
    const withFilter = mapNode(['filter', map(['evaltype', s('AND_OR')])]);
    expect(itemFilterImport(withFilter)).toEqual(map(['evaltype', s('AND_OR')]));
  });
  it('e2e (preview:false): пропущенный filter заменяется дефолтной картой', () => {
    const dr: Rule = {
      type: XML.ARRAY,
      check_unexpected: false,
      rules: {
        filter: {
          type: XML.ARRAY | XML.REQUIRED,
          check_unexpected: false,
          import: { $fn: 'itemFilterImport@7faef8bc' },
          rules: {
            evaltype: {
              type: XML.STRING,
              default: 0,
              in: { '0': 'AND_OR', '1': 'AND', '2': 'OR', '3': 'FORMULA' },
            },
          },
        },
      },
    };
    const h = schemaHooks('6.0');
    // preview: import-хук не зовётся – тег отсутствует.
    expect(texts(validateRules(dr, mapNode(), '/d', ctx({ hooks: h })))).toEqual([
      'Invalid tag "/d": the tag "filter" is missing.',
    ]);
    // preview:false – подстановка дефолта (evaltype AND_OR) проходит валидацию.
    expect(
      validateRules(dr, mapNode(), '/d', ctx({ preview: false, hooks: h })).diagnostics,
    ).toEqual([]);
  });
});

describe('validatePreprocErrHandler@02499152 и defaultPreprocErrHandler@d04df5ec', () => {
  const step: Rule = {
    type: XML.ARRAY,
    check_unexpected: false,
    rules: {
      type: { type: XML.STRING },
      error_handler: {
        type: XML.STRING,
        in: {
          '0': 'ORIGINAL_ERROR',
          '1': 'DISCARD_VALUE',
          '2': 'CUSTOM_VALUE',
          '3': 'CUSTOM_ERROR',
        },
        ex_validate: { $fn: 'validatePreprocErrHandler@02499152' },
      },
    },
  };
  const h = schemaHooks('6.0');
  it('CHECK_NOT_SUPPORTED запрещает ORIGINAL_ERROR; остальные шаги – нет', () => {
    expect(
      validateRules(
        step,
        map(['type', s('CHECK_NOT_SUPPORTED')], ['error_handler', s('DISCARD_VALUE')]),
        '/s',
        ctx({ hooks: h }),
      ).diagnostics,
    ).toEqual([]);
    expect(
      texts(
        validateRules(
          step,
          map(['type', s('CHECK_NOT_SUPPORTED')], ['error_handler', s('ORIGINAL_ERROR')]),
          '/s',
          ctx({ hooks: h }),
        ),
      ),
    ).toEqual(['Invalid tag "/s/error_handler": unexpected constant "ORIGINAL_ERROR".']);
    expect(
      validateRules(
        step,
        map(['type', s('JSONPATH')], ['error_handler', s('ORIGINAL_ERROR')]),
        '/s',
        ctx({ hooks: h }),
      ).diagnostics,
    ).toEqual([]);
  });
  it('defaultPreprocErrHandler: тип 26 -> DISCARD_VALUE, иначе ORIGINAL_ERROR', () => {
    expect(defaultPreprocErrHandler(mapNode(['type', s('26')]))).toBe(1);
    expect(defaultPreprocErrHandler(mapNode(['type', s(26)]))).toBe(1);
    expect(defaultPreprocErrHandler(mapNode(['type', s('JSONPATH')]))).toBe(0);
    expect(defaultPreprocErrHandler(mapNode())).toBe(0);
  });
});

describe('getMediaTypeParametersExtendedRules50 и validateMediaTypeParameters@6a900ba3', () => {
  it('5.0: SCRIPT -> параметр строкой; WEBHOOK -> name/value; иначе пусто', () => {
    const script = getMediaTypeParametersExtendedRules50(mapNode(['type', s('SCRIPT')]));
    expect(script).toEqual({
      type: XML.INDEXED_ARRAY,
      prefix: 'parameter',
      rules: { parameter: { type: XML.STRING } },
    });
    expect(getMediaTypeParametersExtendedRules50(mapNode(['type', s(1)]))).toEqual(script);
    const webhook = getMediaTypeParametersExtendedRules50(mapNode(['type', s('WEBHOOK')]));
    expect((webhook.rules as Record<string, Rule>).parameter.rules).toEqual({
      name: { type: XML.STRING | XML.REQUIRED },
      value: { type: XML.STRING, default: '' },
    });
    expect(getMediaTypeParametersExtendedRules50(mapNode(['type', s('EMAIL')]))).toEqual({
      type: XML.ARRAY,
      rules: {},
    });
  });
  it('e2e: 5.0 – параметр script строкой; 6.4+ – карта sortorder (прежнее поведение)', () => {
    const mt: Rule = {
      type: XML.ARRAY,
      rules: {
        type: { type: XML.STRING },
        parameters: { type: 0, ex_validate: { $fn: 'validateMediaTypeParameters@6a900ba3' } },
      },
    };
    const h50 = schemaHooks('5.0');
    expect(
      validateRules(
        mt,
        map(['type', s('SCRIPT')], ['parameters', list(s('echo 1'))]),
        '/m',
        ctx({ hooks: h50 }),
      ).diagnostics,
    ).toEqual([]);
    expect(
      texts(
        validateRules(
          mt,
          map(['type', s('SCRIPT')], ['parameters', list(map(['sortorder', s('1')]))]),
          '/m',
          ctx({ hooks: h50 }),
        ),
      ),
    ).toEqual(['Invalid tag "/m/parameters/parameter(1)": a character string is expected.']);
    expect(
      validateRules(
        mt,
        map(['type', s('SCRIPT')], ['parameters', list(map(['sortorder', s('1')]))]),
        '/m',
        ctx({ hooks: schemaHooks('6.4') }),
      ).diagnostics,
    ).toEqual([]);
    // 6.4-строитель прежний: SCRIPT -> sortorder/value (не строка, как в 5.0).
    expect(getMediaTypeParametersExtendedRules(mapNode(['type', s('SCRIPT')]))).not.toEqual(
      getMediaTypeParametersExtendedRules50(mapNode(['type', s('SCRIPT')])),
    );
  });
});

describe('getWidgetFieldValueExtendedRules52 (5.2–6.4)', () => {
  const field = (t: ValueScalar): ValueMapNode => mapNode(['type', s(t)]);
  const keys = (r: Rule) => Object.keys((r.rules ?? {}) as Record<string, Rule>);
  it('HOST/ITEM/GRAPH – как в 7.0; MAP…USER/GROUP – строка (default)', () => {
    expect(keys(getWidgetFieldValueExtendedRules52(field('HOST')))).toEqual(['host']);
    expect(keys(getWidgetFieldValueExtendedRules52(field('ITEM')))).toEqual(['host', 'key']);
    expect(keys(getWidgetFieldValueExtendedRules52(field('GRAPH_PROTOTYPE')))).toEqual([
      'host',
      'name',
    ]);
    for (const t of [
      'MAP',
      'SERVICE',
      'SLA',
      'ACTION',
      'MEDIA_TYPE',
      'USER',
      'GROUP',
    ] as ValueScalar[]) {
      expect(getWidgetFieldValueExtendedRules52(field(t))).toEqual({
        type: XML.STRING | XML.REQUIRED,
      });
    }
    expect(keys(getWidgetFieldValueExtendedRules52(field(4)))).toEqual(['host', 'key']);
  });
  it('e2e: 6.0 – значение поля MAP строкой; 8.2 – карта с name', () => {
    const fieldRule: Rule = {
      type: XML.ARRAY,
      rules: {
        type: { type: XML.STRING },
        value: { type: XML.REQUIRED, ex_validate: { $fn: 'validateWidgetFieldValue@53163e02' } },
      },
    };
    const data = map(['type', s('MAP')], ['value', map(['name', s('m')])]);
    expect(texts(validateRules(fieldRule, data, '/f', ctx({ hooks: schemaHooks('6.0') })))).toEqual(
      ['Invalid tag "/f/value": a character string is expected.'],
    );
    expect(
      validateRules(fieldRule, data, '/f', ctx({ hooks: schemaHooks('8.2') })).diagnostics,
    ).toEqual([]);
  });
});

describe('validateScreenItemResource@ad714ed7 (5.0)', () => {
  const screenItem: Rule = {
    type: XML.ARRAY,
    check_unexpected: false,
    rules: {
      resourcetype: { type: XML.STRING },
      style: { type: XML.STRING },
      resource: { type: 0, ex_validate: { $fn: 'validateScreenItemResource@ad714ed7' } },
    },
  };
  const h = schemaHooks('5.0');
  it('GRAPH/LLD_GRAPH: name+host; CLOCK со стилем HOST: key+host', () => {
    expect(
      texts(
        validateRules(
          screenItem,
          map(['resourcetype', s('0')], ['resource', map()]),
          '/si',
          ctx({ hooks: h }),
        ),
      ),
    ).toEqual([
      'Invalid tag "/si/resource": the tag "name" is missing.',
      'Invalid tag "/si/resource": the tag "host" is missing.',
    ]);
    expect(
      validateRules(
        screenItem,
        map(['resourcetype', s('20')], ['resource', map(['name', s('n')], ['host', s('h')])]),
        '/si',
        ctx({ hooks: h }),
      ).diagnostics,
    ).toEqual([]);
    expect(
      texts(
        validateRules(
          screenItem,
          map(['resourcetype', s('7')], ['style', s('2')], ['resource', map()]),
          '/si',
          ctx({ hooks: h }),
        ),
      ),
    ).toEqual([
      'Invalid tag "/si/resource": the tag "key" is missing.',
      'Invalid tag "/si/resource": the tag "host" is missing.',
    ]);
  });
  it('CLOCK не-HOST, не-целый и неизвестный resourcetype – без проверки', () => {
    expect(
      validateRules(
        screenItem,
        map(['resourcetype', s('7')], ['style', s('SERVER_ADDRESS')], ['resource', map()]),
        '/si',
        ctx({ hooks: h }),
      ).diagnostics,
    ).toEqual([]);
    expect(
      validateRules(
        screenItem,
        map(['resourcetype', s('GRAPH')], ['resource', map()]),
        '/si',
        ctx({ hooks: h }),
      ).diagnostics,
    ).toEqual([]);
    expect(
      validateRules(
        screenItem,
        map(['resourcetype', s('99')], ['resource', map()]),
        '/si',
        ctx({ hooks: h }),
      ).diagnostics,
    ).toEqual([]);
  });
});
