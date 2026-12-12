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
import { V2_VERSIONS, schemaHookIds, schemaHooks } from '../../src/core/schema/hooks';
import { getMapElementsExtendedRules, requiredMapElement } from '../../src/core/schema/hooks/maps';
import { getMediaTypeParametersExtendedRules } from '../../src/core/schema/hooks/media';
import {
  getWidgetFieldValueExtendedRules70,
  getWidgetFieldValueExtendedRules80,
} from '../../src/core/schema/hooks/dashboards';
import {
  getYMaxItemExtendedRules,
  getYMinItemExtendedRules,
  validateGraphItems,
} from '../../src/core/schema/hooks/graphs';
import { transformZero2Array } from '../../src/core/schema/hooks/http';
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

describe('гейт сборки (неизвестный идентификатор роняет сборку)', () => {
  it('npm run build: все $fn схем 7.0+ известны реестру (exit 0)', () => {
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
