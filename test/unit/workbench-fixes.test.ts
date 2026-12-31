import { planRenameUpdates } from '../../src/core/rename/apply';
import { fullExpression } from '../../src/core/form/dependencies';
import { planDeletion } from '../../src/core/delete';
import { collectSemanticTokens } from '../../src/core/highlight';
import { legacyLayout } from '../../src/core/form/legacy';
import { describe, expect, it } from 'vitest';
import { JSDOM } from 'jsdom';
import { renderFormHtml } from '../../src/webview/form/render';
import { suggest, userMacros } from '../../src/core/complete/suggest';
import { dependencyOps } from '../../src/core/form/dependencies';
import { layoutForKind } from '../../src/core/form/layouts';
import { locateObjects } from '../../src/core/form/locate';
import { prepareLayout } from '../../src/core/form/prepare';
import { applyEdits } from '../../src/core/edit';
import path from 'node:path';

const text = `zabbix_export:
  version: '7.0'
  templates:
    - uuid: 0123456789ab4def8123456789abcdef
      template: T
      name: T
      items:
        - uuid: 1123456789ab4def8123456789abcdef
          name: a
          key: a
          triggers:
            - uuid: 2123456789ab4def8123456789abcdef
              expression: 'last(/T/a)>1'
              name: first
            - uuid: 3123456789ab4def8123456789abcdef
              expression: 'last(/T/a)>2'
              name: second
              dependencies:
                - name: first
                  expression: 'last(/T/a)>1'
`;

describe('варианты по версии файла', () => {
  const values = (version: string, id: string): string[] =>
    prepareLayout(layoutForKind('item')!, text, 'x', version)
      .tabs.flatMap((t) => t.sections.flatMap((s) => s.rows))
      .find((r) => r.path === id)!
      .options!.map((o) => o.value);

  it('Type и Type of information', () => {
    expect(values('7.4', 'type')).not.toContain('TELEMETRY_QUERY');
    expect(values('8.0', 'type')).toContain('TELEMETRY_QUERY');
    expect(values('6.4', 'type')).not.toContain('BROWSER');
    expect(values('7.4', 'value_type')).not.toContain('JSON');
    expect(values('6.4', 'value_type')).not.toContain('BINARY');
  });
});

describe('зависимости триггеров', () => {
  it('выражение в зависимости меняется вместе с триггером', () => {
    const trigger = locateObjects(text).find((o) => o.kind === 'trigger')!;
    const ops = dependencyOps(
      text,
      trigger,
      { expression: 'last(/T/a)>5' },
      { expression: 'last(/T/a)>1' },
    );
    const result = applyEdits(text, ops, {
      schemasDir: path.join(__dirname, '../../schemas'),
      version: '7.0',
    });
    let out = text;
    for (const r of [...result.replacements].sort((a, b) => b.range.start - a.range.start)) {
      out = out.slice(0, r.range.start) + r.newText + out.slice(r.range.end);
    }
    expect(out.match(/last\(\/T\/a\)>5/g)).toHaveLength(1);
    expect(out).toMatch(/- name: first\n +expression: 'last\(\/T\/a\)>5'/);
  });
});

describe('препроцессинг правила обнаружения', () => {
  it.each(['5.0', '5.4', '6.4', '7.0', '8.0'])('%s: те же шаги, что в схеме Zabbix', (version) => {
    const found = new Set<string>();
    const walk = (node: any, at: string): void => {
      if (node === null || typeof node !== 'object') return;
      if (at.endsWith('discovery_rule.preprocessing.step.type') && node.in) {
        Object.values(node.in as Record<string, string>).forEach((v) => found.add(v));
      }
      for (const [key, child] of Object.entries<any>(node)) {
        if (key === 'rules') {
          for (const [name, rule] of Object.entries(child)) walk(rule, `${at}.${name}`);
        } else if (key !== 'in') walk(child, at);
      }
    };
    walk(require(`../../schemas/${version}.json`), '');
    const row = prepareLayout(layoutForKind('discovery-rule')!, text, 'x', version)
      .tabs.flatMap((t) => t.sections.flatMap((s) => s.rows))
      .find((r) => r.id === 'preprocessing')!;
    const shown = row.columns!.find((c) => c.path === 'type')!.options!.map((o) => o.value);
    expect(shown.sort()).toEqual([...found].sort());
  });
});

describe('дополнение выражений триггера', () => {
  const data = {
    macros: userMacros('{$CPU.MAX} {$A:"x"} {$CPU.MAX}'),
    keys: [],
    hosts: { T: ['a'] },
  };
  const options = (before: string, explicit = false): string[] =>
    suggest(before, 'expression', data, explicit)?.options ?? [];

  it('пользовательские макросы', () => {
    expect(options('last(/T/a)>{$')).toEqual(['{$CPU.MAX}', '{$A}']);
    expect(options('{')).toContain('{T:');
  });

  it('логические операции и функции без скобок', () => {
    expect(options('last(/T/a)>1 o')).toContain('or');
    expect(options('last(/T/a)>1 ', true)).toEqual(['and', 'or', 'not']);
    expect(options('last(/T/a)>1 ')).toEqual([]);
    expect(options('la')).toContain('last');
  });
});

describe('формы Zabbix 5.0', () => {
  const tabs = (kind: 'item' | 'template' | 'trigger', version: string): string => {
    const root = new JSDOM(
      renderFormHtml(legacyLayout(layoutForKind(kind)!, version), {}, { version }),
    ).window.document;
    return [...root.querySelectorAll('.ui-tabs-nav li')].map((li) => li.textContent).join();
  };
  it('теги и applications по версии', () => {
    expect(tabs('template', '5.0')).toBe('Template,Applications,Tags,Macros');
    expect(tabs('template', '6.0')).toBe('Template,Tags,Macros,Value mapping');
    expect(tabs('item', '5.0')).not.toContain('Tags');
    expect(tabs('trigger', '5.0')).toContain('Tags');
  });
});

describe('XML и старый синтаксис', () => {
  const xml = `<?xml version="1.0"?>
<zabbix_export>
    <version>5.0</version>
    <value_maps>
        <value_map>
            <name>a</name>
        </value_map>
    </value_maps>
</zabbix_export>
`;
  const patch = (text: string, ops: Parameters<typeof applyEdits>[1]): string => {
    const options = { schemasDir: path.join(__dirname, '../../schemas'), version: '5.0' };
    let out = text;
    const { replacements } = applyEdits(text, ops, options);
    for (const r of [...replacements].sort((a, b) => b.range.start - a.range.start)) {
      out = out.slice(0, r.range.start) + r.newText + out.slice(r.range.end);
    }
    return out;
  };

  it('замена списка сохраняет строки, value map в XML удаляется', () => {
    const set = patch(xml, [
      { kind: 'set', path: ['zabbix_export', 'value_maps'], value: [{ name: 'b' }] },
    ]);
    expect(set).toBe(xml.replace('<name>a<', '<name>b<'));
    const plan = planDeletion(set, '5.0', { nodeId: 'valuemap::b' });
    expect(plan.notFound).toBe(false);
    expect(patch(set, plan.ops)).not.toContain('value_map');
  });

  it('{func()} внутри элемента, JavaScript в params', () => {
    const text = `zabbix_export:
  version: '5.0'
  templates:
    - template: T
      items:
        - key: a
          preprocessing:
            - type: JAVASCRIPT
              params: return value;
          triggers:
            - expression: '{diff()}=1 and {strlen()}>0'
`;
    const tokens = collectSemanticTokens(text, '5.0', 'yaml');
    const lines = tokens.map((t) => text.slice(t.start, t.end));
    expect(lines).toContain('return');
    expect(lines).toContain('diff');
  });

  it('XML: JavaScript в списке parameters', () => {
    const text = `<?xml version="1.0"?>
<zabbix_export><version>6.0</version><templates><template><items><item><preprocessing><step>
<type>JAVASCRIPT</type><parameters><parameter>return value;</parameter></parameters>
</step></preprocessing></item></items></template></templates></zabbix_export>
`;
    const tokens = collectSemanticTokens(text, '6.0', 'xml');
    expect(tokens.map((t) => text.slice(t.start, t.end))).toContain('return');
  });
});

describe('триггер внутри элемента (5.0)', () => {
  it('короткая запись сопоставляется с полной записью зависимости', () => {
    expect(fullExpression('{last()}>1 and {$M}>0', 'H', 'k')).toBe('{H:k.last()}>1 and {$M}>0');
  });
});

describe('переименование value map шаблона (5.4+)', () => {
  it('ссылка элемента переименовывается вместе с ним', () => {
    const source = `zabbix_export:
  version: '7.0'
  templates:
    - template: T
      valuemaps:
        - name: State
      items:
        - key: a
          valuemap:
            name: State
`;
    const located = locateObjects(source).find((o) => o.kind === 'template')!;
    const plan = planRenameUpdates(
      source,
      located,
      [{ kind: 'set', path: [...located.editPath, 'valuemaps'], value: [{ name: 'Status' }] }],
      [],
    );
    expect(plan.updates.map((u) => u.newText)).toContain('Status');
  });
});
