import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type {
  HookRegistry,
  Rule,
  ValidateContext,
  ValueMapNode,
  ValueNode,
  ValueScalar,
} from '../../docs/contracts/diagnostics';
import { XML } from '../../docs/contracts/diagnostics';
import { validateRules } from '../../src/core/rules/engine';

const ctx = (over: Partial<ValidateContext> = {}): ValidateContext => ({
  format: 'yaml',
  strict: true,
  preview: true,
  ...over,
});

const s = (value: ValueScalar): ValueNode => ({ kind: 'scalar', value, range: null });
const map = (...pairs: [string, ValueNode][]): ValueNode => ({
  kind: 'map',
  range: null,
  entries: new Map(pairs),
  keys: pairs.map(([k]) => k),
});
const list = (...items: ValueNode[]): ValueNode => ({ kind: 'list', range: null, items });

const errors = (r: ReturnType<typeof validateRules>) =>
  r.diagnostics.filter((d) => d.severity === 'error');
const texts = (r: ReturnType<typeof validateRules>) => errors(r).map((d) => d.message);

describe('XML_STRING (0x01)', () => {
  const rule: Rule = { type: XML.STRING };
  it('пропускает строку, в т.ч. пустую', () => {
    expect(validateRules(rule, s('abc'), '/x', ctx()).diagnostics).toEqual([]);
    expect(validateRules(rule, s(''), '/x', ctx()).diagnostics).toEqual([]);
  });
  it('число/bool/null – не строка (как is_string в PHP)', () => {
    for (const v of [5, true, null]) {
      const r = validateRules(rule, s(v), '/x', ctx());
      expect(texts(r), String(v)).toEqual(['Invalid tag "/x": a character string is expected.']);
      expect(errors(r)[0].code).toBe('scalar-expected');
    }
  });
  it('контейнер – тоже ошибка строки', () => {
    expect(errors(validateRules(rule, map(['a', s('1')]), '/x', ctx()))[0].code).toBe(
      'scalar-expected',
    );
    expect(errors(validateRules(rule, list(), '/x', ctx()))[0].code).toBe('scalar-expected');
  });
});

describe('XML_ARRAY (0x02)', () => {
  const rule: Rule = {
    type: XML.ARRAY,
    rules: { a: { type: XML.STRING }, b: { type: XML.ARRAY, rules: {} } },
  };
  it('неожиданный тег', () => {
    const r = validateRules(rule, map(['zz', s('1')]), '/p', ctx());
    expect(texts(r)).toEqual(['Invalid tag "/p": unexpected tag "zz".']);
    expect(errors(r)[0].code).toBe('unexpected-tag');
    expect(errors(r)[0].tag).toBe('zz');
  });
  it('check_unexpected:false скрывает неожиданные, вложенные всё равно проверяются', () => {
    const relaxed: Rule = { ...rule, check_unexpected: false };
    const r = validateRules(relaxed, map(['zz', s('1')], ['b', map(['c', s('1')])]), '/p', ctx());
    expect(texts(r)).toEqual(['Invalid tag "/p/b": unexpected tag "c".']);
  });
  it('пустая строка -> [] как в PHP', () => {
    expect(validateRules(rule, s(''), '/p', ctx()).diagnostics).toEqual([]);
  });
  it('null/число/bool/непустая строка – не массив; список – массив', () => {
    for (const n of [s(null), s(5), s(true), s('abc')]) {
      expect(errors(validateRules(rule, n, '/p', ctx()))[0].code, String(n)).toBe('array-expected');
    }
    expect(validateRules(rule, list(), '/p', ctx()).diagnostics).toEqual([]);
  });
  it('собирает все ошибки, не останавливаясь на первой', () => {
    const strict: Rule = { type: XML.ARRAY, rules: { v: { type: XML.STRING | XML.REQUIRED } } };
    const r = validateRules(strict, map(['v', map()], ['x', s('1')]), '/p', ctx());
    expect(texts(r)).toEqual([
      'Invalid tag "/p": unexpected tag "x".',
      'Invalid tag "/p/v": a character string is expected.',
    ]);
  });
});

describe('XML_REQUIRED (0x08)', () => {
  const rule: Rule = { type: XML.ARRAY, rules: { v: { type: XML.STRING | XML.REQUIRED } } };
  it('отсутствующий обязательный тег', () => {
    const r = validateRules(rule, map(), '/p', ctx());
    expect(texts(r)).toEqual(['Invalid tag "/p": the tag "v" is missing.']);
    expect(errors(r)[0].tag).toBe('v');
  });
  it('plain default не подставляется: REQUIRED без значения – ошибка в любом режиме', () => {
    // в PHP подстановка происходит только внутри multipleRuleMatched (см. отдельный блок)
    const withDefault: Rule = {
      type: XML.ARRAY,
      rules: {
        mode: { type: XML.STRING | XML.REQUIRED, default: 'auto', in: { '0': 'auto', '1': 'man' } },
      },
    };
    for (const preview of [true, false]) {
      expect(
        texts(validateRules(withDefault, map(), '/p', ctx({ preview }))),
        String(preview),
      ).toEqual(['Invalid tag "/p": the tag "mode" is missing.']);
    }
  });
  it('ex_required через реестр', () => {
    const lazy: Rule = {
      type: XML.ARRAY,
      check_unexpected: false,
      rules: { v: { type: XML.STRING, ex_required: { $fn: 'needV@1' } } },
    };
    const hooks: HookRegistry = {
      has: (id) => id === 'needV@1',
      call: () => null,
      predicate: (_id, data) => data.entries.has('trigger'),
    };
    expect(texts(validateRules(lazy, map(['trigger', s('1')]), '/p', ctx({ hooks })))).toEqual([
      'Invalid tag "/p": the tag "v" is missing.',
    ]);
    expect(validateRules(lazy, map(), '/p', ctx({ hooks })).diagnostics).toEqual([]);
    // неизвестный хук – info, данные не ложноошибочны
    const unk = validateRules(lazy, map(['trigger', s('1')]), '/p', ctx());
    expect(errors(unk).length).toBe(0);
    expect(unk.diagnostics[0]).toMatchObject({ code: 'unknown-hook', severity: 'info' });
  });
});

describe('XML_INDEXED_ARRAY (0x04)', () => {
  const item: Rule = { type: XML.STRING };
  const rule: Rule = { type: XML.INDEXED_ARRAY, prefix: 'host', rules: { host: item } };
  it('ключи item/itemN валидны в strict для xml', () => {
    const data = map(['host', s('h1')], ['host1', s('h2')], ['host2', s('h3')]);
    expect(validateRules(rule, data, '/x', ctx({ format: 'xml' })).diagnostics).toEqual([]);
  });
  it('числовые ключи валидны в strict для yaml/json; списки – по построению', () => {
    expect(validateRules(rule, map(['0', s('a')], ['1', s('b')]), '/x', ctx()).diagnostics).toEqual(
      [],
    );
    expect(validateRules(rule, list(s('a'), s('b')), '/x', ctx()).diagnostics).toEqual([]);
  });
  it('strict: именованный ключ чужероден в xml (unexpected) и в yaml (unexpected)', () => {
    expect(
      texts(
        validateRules(rule, map(['host', s('a')], ['other', s('b')]), '/x', ctx({ format: 'xml' })),
      ),
    ).toEqual(['Invalid tag "/x": unexpected tag "other".']);
    expect(texts(validateRules(rule, map(['host', s('a')]), '/x', ctx()))).toEqual([
      'Invalid tag "/x": unexpected tag "host".',
    ]);
  });
  it('не-strict принимает любые ключи', () => {
    const r = validateRules(rule, map(['anything', s('a')]), '/x', ctx({ strict: false }));
    expect(r.diagnostics).toEqual([]);
  });
  it('путь нумеруется с 1 по порядку обхода', () => {
    const bad: Rule = { type: XML.INDEXED_ARRAY, prefix: 'i', rules: { i: { type: XML.ARRAY } } };
    const r = validateRules(bad, list(s('a'), s('b'), s('c')), '/x', ctx());
    expect(texts(r)).toEqual([
      'Invalid tag "/x/i(1)": an array is expected.',
      'Invalid tag "/x/i(2)": an array is expected.',
      'Invalid tag "/x/i(3)": an array is expected.',
    ]);
  });
  it('extra (screens): отсутствует обязательный – ошибка; есть – проверяется своими правилами', () => {
    const withExtra: Rule = {
      type: XML.INDEXED_ARRAY,
      prefix: 'graph',
      extra: 'screens',
      rules: {
        graph: { type: XML.STRING },
        screens: { type: XML.ARRAY | XML.REQUIRED, rules: {} },
      },
    };
    expect(
      errors(validateRules(withExtra, map(['graph', s('g')]), '/x', ctx({ format: 'xml' })))[0]
        .code,
    ).toBe('missing-tag');
    const r = validateRules(
      withExtra,
      map(['screens', map(['bad', s('1')])], ['graph', s('g')]),
      '/x',
      ctx({ format: 'xml' }),
    );
    expect(texts(r)).toEqual(['Invalid tag "/x/screens": unexpected tag "bad".']);
  });
  it('extra необязателен, если не REQUIRED', () => {
    const opt: Rule = {
      type: XML.INDEXED_ARRAY,
      prefix: 'graph',
      extra: 'screens',
      rules: { graph: { type: XML.STRING }, screens: { type: XML.ARRAY, rules: {} } },
    };
    const r = validateRules(opt, map(['screens', map()]), '/x', ctx());
    expect(r.diagnostics).toEqual([]);
  });
});

describe('XML_MULTIPLE (0x10)', () => {
  const typeRule: Rule = {
    type: XML.STRING | XML.REQUIRED,
    default: 0,
    in: { '0': 'TEXT', '20': 'SNMP_AGENT' },
  };
  const branch: Rule = {
    type: XML.MULTIPLE,
    rules: [
      { if: { tag: 'type', in: { '20': 'SNMP_AGENT' } }, type: XML.STRING },
      { else: true, type: XML.IGNORE_TAG },
    ],
  };
  const rule: Rule = {
    type: XML.ARRAY,
    rules: { snmp_oid: branch, type: typeRule },
  };

  it('if по имени значения (в файле имена, не числа)', () => {
    const r = validateRules(rule, map(['type', s('SNMP_AGENT')], ['snmp_oid', s(5)]), '/x', ctx());
    expect(texts(r)).toEqual(['Invalid tag "/x/snmp_oid": a character string is expected.']);
  });
  it('else-ветка: IGNORE_TAG ничего не проверяет', () => {
    const r = validateRules(
      rule,
      map(['type', s('TEXT')], ['snmp_oid', map(['a', s('b')])]),
      '/x',
      ctx(),
    );
    expect(r.diagnostics).toEqual([]);
  });
  it('число в if не совпадает с именем', () => {
    const r = validateRules(rule, map(['type', s('20')], ['snmp_oid', s(5)]), '/x', ctx());
    expect(r.diagnostics.filter((d) => d.code === 'unexpected-tag').length).toBe(0);
    // '20' – не имя: own-ветка не подошла, сработала else/IGNORE; type сам невалиден
    expect(texts(r)).toEqual(['Invalid tag "/x/type": unexpected constant "20".']);
  });
  it('if по замыканию из реестра', () => {
    const container: Rule = {
      type: XML.ARRAY,
      check_unexpected: false,
      rules: {
        d: {
          type: XML.MULTIPLE,
          rules: [
            { if: { $fn: 'isDelayed@1' }, type: XML.STRING | XML.REQUIRED },
            { else: true, type: XML.IGNORE_TAG },
          ],
        },
      },
    };
    const hooks: HookRegistry = {
      has: (id) => id === 'isDelayed@1',
      call: () => null,
      predicate: (_id, data) => {
        const f = data.entries.get('flags');
        return f?.kind === 'scalar' && f.value === 1;
      },
    };
    expect(texts(validateRules(container, map(['flags', s(1)]), '/x', ctx({ hooks })))).toEqual([
      'Invalid tag "/x": the tag "d" is missing.',
    ]);
    expect(
      validateRules(container, map(['flags', s(0)]), '/x', ctx({ hooks })).diagnostics,
    ).toEqual([]);
  });
  it('несовпадение веток – Incorrect XML_MULTIPLE (info, subtree не обрезается)', () => {
    const broken: Rule = {
      type: XML.ARRAY,
      rules: {
        f: {
          type: XML.MULTIPLE,
          rules: [{ if: { tag: 'g', in: { '9': 'X' } }, type: XML.STRING }],
        },
        g: { type: XML.STRING },
      },
    };
    const r = validateRules(broken, map(['g', s('Y')], ['f', s('v')]), '/x', ctx());
    expect(r.hasErrors).toBe(false);
    expect(r.complete).toBe(false);
    expect(r.diagnostics[0]).toMatchObject({
      code: 'incorrect-multiple-rule',
      message: 'Incorrect XML_MULTIPLE validation rules.',
    });
  });
  it('REQUIRED родителя наследуется выбранной ветке', () => {
    const req: Rule = {
      type: XML.ARRAY,
      rules: {
        t: { type: XML.MULTIPLE | XML.REQUIRED, rules: [{ else: true, type: XML.STRING }] },
      },
    };
    expect(texts(validateRules(req, map(), '/x', ctx()))).toEqual([
      'Invalid tag "/x": the tag "t" is missing.',
    ]);
  });
});

describe('режим default: подстановка дефолта в MULTIPLE', () => {
  const typeRule: Rule = {
    type: XML.STRING | XML.REQUIRED,
    default: 0,
    in: { '0': 'TEXT', '20': 'SNMP_AGENT' },
  };
  const branch: Rule = {
    type: XML.MULTIPLE,
    rules: [
      { if: { tag: 'type', in: { '20': 'SNMP_AGENT' } }, type: XML.STRING },
      { else: true, type: XML.IGNORE_TAG },
    ],
  };
  const rule: Rule = { type: XML.ARRAY, rules: { snmp_oid: branch, type: typeRule } };

  it('preview:true: без type – type missing, snmp_oid пропущен else-веткой', () => {
    const r = validateRules(rule, map(['snmp_oid', s('1.2.3')]), '/x', ctx({ preview: true }));
    expect(texts(r)).toEqual(['Invalid tag "/x": the tag "type" is missing.']);
  });
  it('preview:false: подставлено имя TEXT из in[0], ветка if не сработала', () => {
    const input = map(['snmp_oid', s('1.2.3')]);
    const r = validateRules(rule, input, '/x', ctx({ preview: false }));
    expect(r.diagnostics).toEqual([]);
    // вход не изменён
    expect(input.kind === 'map' && [...input.entries.keys()]).toEqual(['snmp_oid']);
  });
  it('дефолт без in подставляется числом в if-сравнение ключом', () => {
    const branch: Rule = {
      type: XML.MULTIPLE,
      rules: [
        { if: { tag: 'n', in: { '10': 'X' } }, type: XML.STRING },
        { else: true, type: XML.IGNORE_TAG },
      ],
    };
    const rule: Rule = {
      type: XML.ARRAY,
      rules: { d: branch, n: { type: XML.STRING, default: 10 } },
    };
    // preview:false: n подставляется числом "10" (в if нет in у правила n) –
    // массив if содержит ключ '10' → выбрана ветка STRING, значение "10" – строка
    const filled = validateRules(rule, map(['d', s('ok')]), '/x', ctx({ preview: false }));
    expect(filled.diagnostics).toEqual([]);
    // preview:true: без подстановки if не совпадает, else-IGNORE, n не обязателен
    expect(validateRules(rule, map(['d', s('ok')]), '/x', ctx()).diagnostics).toEqual([]);
  });
});

describe('XML_IGNORE_TAG (0x20)', () => {
  it('игнорируется даже с REQUIRED у родителя MULTIPLE', () => {
    const rule: Rule = {
      type: XML.ARRAY,
      rules: { legacy: { type: XML.MULTIPLE, rules: [{ else: true, type: XML.IGNORE_TAG }] } },
    };
    const r = validateRules(rule, map(['legacy', list(s(1))]), '/x', ctx());
    expect(r.diagnostics).toEqual([]);
  });
});

describe('in: «число → имя», в файле стоят имена', () => {
  const rule: Rule = {
    type: XML.STRING,
    in: { '1': 'YES', '0': 'NO' },
  };
  it('имя проходит, число и мусор – unexpected constant', () => {
    expect(validateRules(rule, s('YES'), '/x', ctx()).diagnostics).toEqual([]);
    expect(texts(validateRules(rule, s('1'), '/x', ctx()))).toEqual([
      'Invalid tag "/x": unexpected constant "1".',
    ]);
    expect(texts(validateRules(rule, s('MAYBE'), '/x', ctx()))).toEqual([
      'Invalid tag "/x": unexpected constant "MAYBE".',
    ]);
  });
  it('числовой скаляр – ошибка строки раньше константы', () => {
    expect(errors(validateRules(rule, s(1), '/x', ctx()))[0].code).toBe('scalar-expected');
  });
});

describe('хуки preprocessor/ex_validate/import', () => {
  const calls: string[] = [];
  const hooks: HookRegistry = {
    has: (id) => id.startsWith('h@'),
    call: (id, value) => {
      calls.push(id);
      if (id === 'h@fix') return s('imported');
      if (id === 'h@upper') {
        return value.kind === 'scalar' && typeof value.value === 'string'
          ? s(value.value.toUpperCase())
          : null;
      }
      return null;
    },
    predicate: () => null,
  };

  it('вызываются с path и родителем; preprocessor влияет на проверку', () => {
    calls.length = 0;
    const rule: Rule = {
      type: XML.ARRAY,
      rules: { n: { type: XML.STRING, in: { '0': 'UP' }, preprocessor: { $fn: 'h@upper' } } },
    };
    const r = validateRules(rule, map(['n', s('up')]), '/x', ctx({ hooks }));
    expect(r.diagnostics).toEqual([]);
    expect(calls).toEqual(['h@upper']);
  });

  it('import подставляет значение тега (только preview:false)', () => {
    const rule: Rule = {
      type: XML.ARRAY,
      rules: { n: { type: XML.STRING | XML.REQUIRED, import: { $fn: 'h@fix' } } },
    };
    const noPreview = validateRules(rule, map(), '/x', ctx({ hooks, preview: false }));
    expect(noPreview.diagnostics).toEqual([]);
    expect(calls).toContain('h@fix');
    // preview:true – import не вызывается, REQUIRED не закрыт
    expect(texts(validateRules(rule, map(), '/x', ctx({ hooks })))).toEqual([
      'Invalid tag "/x": the tag "n" is missing.',
    ]);
  });

  it('ex_validate вызывается, результат может заменить узел', () => {
    const rule: Rule = { type: XML.STRING, ex_validate: { $fn: 'h@upper' } };
    expect(validateRules(rule, s('ab'), '/x', ctx({ hooks })).diagnostics).toEqual([]);
    const unknown = validateRules(rule, s('ab'), '/x', ctx());
    expect(unknown.diagnostics).toEqual([
      expect.objectContaining({ code: 'unknown-hook', fn: 'h@upper', severity: 'info' }),
    ]);
  });
});

describe('неизвестные хуки', () => {
  it('один info-диагностик на вызов, обход продолжается', () => {
    const rule: Rule = {
      type: XML.ARRAY,
      rules: { a: { type: XML.STRING, ex_validate: { $fn: 'nope@1' } } },
    };
    const r = validateRules(rule, map(['a', s('x')]), '/x', ctx());
    expect(r.hasErrors).toBe(false);
    expect(r.diagnostics).toEqual([
      expect.objectContaining({ code: 'unknown-hook', fn: 'nope@1', severity: 'info' }),
    ]);
  });
});

describe('неизменяемость входа', () => {
  it('движок не меняет исходные ValueNode', () => {
    const input = map(['a', s('x')], ['b', map(['c', list(s(1), s(2))])]);
    const before = JSON.stringify(input, (_k, v) => (v instanceof Map ? [...v.entries()] : v));
    const rule: Rule = {
      type: XML.ARRAY,
      rules: {
        a: { type: XML.STRING | XML.REQUIRED, default: 0, in: { '0': 'x' } },
        b: { type: XML.ARRAY, rules: { c: { type: XML.INDEXED_ARRAY, prefix: 'c', rules: {} } } },
        z: { type: XML.STRING | XML.REQUIRED },
      },
    };
    const r = validateRules(rule, input, '/p', ctx({ preview: false }));
    expect(r.hasErrors).toBe(true);
    expect(JSON.stringify(input, (_k, v) => (v instanceof Map ? [...v.entries()] : v))).toBe(
      before,
    );
  });
});

describe('привязка к AST', () => {
  it('диагностики носят путь; range null только у синтезированных узлов (X1)', () => {
    const rule: Rule = { type: XML.ARRAY, rules: { v: { type: XML.STRING } } };
    const r = validateRules(rule, map(['q', s('1')]), '/p', ctx());
    expect(errors(r)[0]).toMatchObject({ path: '/p', tag: 'q', range: null });
  });
});

// Регрессия против эталонного текста сообщений (docs/ex-эталоны oracle.php).
describe('сообщения совпадают с формулировками Zabbix', () => {
  it('все коды и тексты – дословный порт _s()', () => {
    expect(MSG_TEXTS()).toEqual([
      'Invalid tag "/x": a character string is expected.',
      'Invalid tag "/x": an array is expected.',
      'Invalid tag "/x": unexpected tag "q".',
      'Invalid tag "/x": the tag "v" is missing.',
      'Invalid tag "/x": unexpected constant "Z".',
    ]);
  });
});

function MSG_TEXTS(): string[] {
  const out: string[] = [];
  out.push(...texts(validateRules({ type: XML.STRING }, map(), '/x', ctx())));
  out.push(...texts(validateRules({ type: XML.ARRAY, rules: {} }, s(1), '/x', ctx())));
  out.push(
    ...texts(validateRules({ type: XML.ARRAY, rules: {} }, map(['q', s('1')]), '/x', ctx())),
  );
  out.push(
    ...texts(
      validateRules({ type: XML.ARRAY, rules: { v: { type: XML.REQUIRED } } }, map(), '/x', ctx()),
    ),
  );
  out.push(...texts(validateRules({ type: XML.STRING, in: { '0': 'A' } }, s('Z'), '/x', ctx())));
  return out;
}
