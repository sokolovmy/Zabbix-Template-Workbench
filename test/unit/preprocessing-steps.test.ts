import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { layoutForKind } from '../../src/core/form/layouts';
import {
  STEP_SPECS,
  addStepGroup,
  changeStepType,
  defaultParameters,
  fieldVisible,
  removeStepGroup,
  setStepParam,
  stepSupportsOnFail,
} from '../../src/core/forms/preprocessing';
import { PREPROCESSING_TYPE_OPTIONS } from '../../src/core/forms/item.layout';
import { renderFormHtml } from '../../src/webview/form/render';

const item = layoutForKind('item')!;
const html = (steps: unknown[], version = '8.2'): string =>
  renderFormHtml(item, { preprocessing: steps as never }, { version });

describe('список типов шага', () => {
  it('разбит на группы как в Zabbix, порядок групп и типов сохранён', () => {
    const out = html([{ type: 'REGEX', parameters: ['', ''] }]);
    const labels = [...out.matchAll(/<optgroup label="([^"]+)">/g)].map((m) => m[1]);
    expect(labels).toEqual([
      'Text',
      'Structured data',
      'SNMP',
      'Arithmetic',
      'Change',
      'Numeral systems',
      'Custom scripts',
      'Validation',
      'Throttling',
      'Prometheus',
    ]);
    expect(out.match(/<optgroup/g)).toHaveLength(out.match(/<\/optgroup>/g)!.length);
  });

  it('все типы схемы 8.2 присутствуют в списке', () => {
    const schema = JSON.parse(
      readFileSync(path.resolve(__dirname, '../../schemas/8.2.json'), 'utf8'),
    );
    const found: string[][] = [];
    const walk = (o: unknown, at: string): void => {
      if (o && typeof o === 'object') {
        for (const [k, v] of Object.entries(o as Record<string, unknown>)) {
          const p = `${at}/${k}`;
          if (p.endsWith('/item/rules/preprocessing/rules/step') && found.length === 0) {
            found.push(Object.values((v as any).rules.type.in) as string[]);
          }
          walk(v, p);
        }
      }
    };
    walk(schema, '');
    const options = PREPROCESSING_TYPE_OPTIONS.map((o) => o.value).sort();
    expect(options).toEqual([...found[0]].sort());
  });

  it('типы, которых нет в версии файла, скрыты (since)', () => {
    const old = html([{ type: 'REGEX', parameters: ['', ''] }], '5.0');
    expect(old).not.toContain('value="SNMP_WALK_VALUE"');
    expect(old).not.toContain('value="CHECK_NOT_SUPPORTED"');
    expect(old).not.toContain('label="SNMP"');
    const mid = html([{ type: 'REGEX', parameters: ['', ''] }], '6.4');
    expect(mid).toContain('value="SNMP_WALK_VALUE"');
    expect(mid).not.toContain('value="SNMP_GET_VALUE"');
    expect(html([{ type: 'REGEX' }], '7.0')).toContain('value="SNMP_GET_VALUE"');
  });

  it('выбранный тип отмечен selected', () => {
    expect(html([{ type: 'JSONPATH', parameters: ['$.a'] }])).toMatch(
      /<option value="JSONPATH" selected="selected">JSONPath<\/option>/,
    );
  });
});

describe('поля параметров по типу', () => {
  const inputs = (out: string): string[] =>
    [...out.matchAll(/name="parameters\[(\d+)\]"/g)].map((m) => m[1]);

  it('у типов без параметров полей нет', () => {
    for (const type of ['SIMPLE_CHANGE', 'BOOL_TO_DECIMAL', 'DISCARD_UNCHANGED', 'XML_TO_JSON']) {
      expect(inputs(html([{ type }]))).toEqual([]);
    }
  });

  it('MULTIPLIER – одно поле «number», REGEX – pattern и output', () => {
    expect(html([{ type: 'MULTIPLIER', parameters: ['0.001'] }])).toMatch(
      /name="parameters\[0\]" value="0.001" placeholder="number"/,
    );
    const regex = html([{ type: 'REGEX', parameters: ['(\\d+)', '\\1'] }]);
    expect(inputs(regex)).toEqual(['0', '1']);
    expect(regex).toContain('placeholder="pattern"');
    expect(regex).toContain('placeholder="output"');
  });

  it('IN_RANGE – min и max; STR_REPLACE – search string и replacement', () => {
    expect(html([{ type: 'IN_RANGE', parameters: ['1', '2'] }])).toContain('placeholder="max"');
    expect(html([{ type: 'STR_REPLACE', parameters: ['a', 'b'] }])).toContain(
      'placeholder="replacement"',
    );
  });

  it('CSV_TO_JSON – delimiter, qualifier и чекбокс With header row', () => {
    const out = html([{ type: 'CSV_TO_JSON', parameters: [',', '"', '1'] }]);
    expect(out).toContain('placeholder="delimiter"');
    expect(out).toContain('placeholder="qualifier"');
    expect(out).toMatch(
      /name="parameters\[2\]" value="1" class="checkbox-radio" checked="checked"/,
    );
    expect(out).toContain('With header row');
    expect(html([{ type: 'CSV_TO_JSON', parameters: [',', '"', '0'] }])).not.toMatch(
      /name="parameters\[2\]"[^>]*checked/,
    );
  });

  it('Prometheus pattern: поле label только при output = label', () => {
    const value = html([{ type: 'PROMETHEUS_PATTERN', parameters: ['m', 'value', ''] }]);
    expect(value).toMatch(/<option value="sum">sum<\/option>/);
    expect(value).not.toContain('placeholder="label"');
    expect(html([{ type: 'PROMETHEUS_PATTERN', parameters: ['m', 'label', 'x'] }])).toContain(
      'placeholder="label"',
    );
  });

  it('CHECK_NOT_SUPPORTED: паттерн виден, только когда выбран не «any error»', () => {
    const any = html([{ type: 'CHECK_NOT_SUPPORTED', parameters: ['-1', ''] }]);
    expect(any).toContain('any error');
    expect(any).not.toContain('placeholder="pattern"');
    expect(html([{ type: 'CHECK_NOT_SUPPORTED', parameters: ['0', 'x'] }])).toContain(
      'placeholder="pattern"',
    );
  });

  it('SNMP walk value: OID и формат; SNMP walk to JSON – группы с Add/Remove', () => {
    expect(html([{ type: 'SNMP_WALK_VALUE', parameters: ['.1.3', '0'] }])).toContain(
      'UTF-8 from Hex-STRING',
    );
    const json = html([
      { type: 'SNMP_WALK_TO_JSON', parameters: ['a', '.1', '0', 'b', '.2', '1'] },
    ]);
    expect(inputs(json)).toEqual(['0', '1', '2', '3', '4', '5']);
    expect(json.match(/step-group-remove/g)).toHaveLength(2);
    expect(json).toContain('step-group-add');
  });

  it('JAVASCRIPT – поле с подсветкой и Edit (окно редактора)', () => {
    const out = html([{ type: 'JAVASCRIPT', parameters: ['return 1;'] }]);
    expect(out).toContain('multilineinput-control');
    expect(out).toContain('js-script-edit');
    expect(out).toContain('zbx-code-field-cell');
    expect(out).toMatch(/<textarea name="parameters\[0\]"/); // правится inline
    expect(out).not.toContain('readonly');
  });

  it('Custom on fail есть не у всех типов', () => {
    expect(html([{ type: 'TRIM', parameters: [''] }])).not.toContain('_on_fail"');
    expect(html([{ type: 'JSONPATH', parameters: [''] }])).toContain('_on_fail"');
    expect(stepSupportsOnFail('JAVASCRIPT')).toBe(false);
    expect(stepSupportsOnFail('REGEX')).toBe(true);
  });

  it('при выбранном DISCARD_VALUE поля значения/ошибки нет, при CUSTOM_VALUE – есть', () => {
    const discard = html([
      { type: 'MULTIPLIER', parameters: ['1'], error_handler: 'DISCARD_VALUE' },
    ]);
    expect(discard).not.toMatch(/name="error_handler_params"/);
    const custom = html([
      {
        type: 'MULTIPLIER',
        parameters: ['1'],
        error_handler: 'CUSTOM_VALUE',
        error_handler_params: '0',
      },
    ]);
    expect(custom).toMatch(/name="error_handler_params"/);
    expect(custom).not.toContain('value="ORIGINAL_ERROR"');
  });
});

describe('логика шага', () => {
  it('смена типа сбрасывает параметры на умолчания и убирает ненужное', () => {
    const next = changeStepType(
      {
        type: 'JSONPATH',
        parameters: ['$.a'],
        error_handler: 'CUSTOM_ERROR',
        error_handler_params: 'x',
      },
      'TRIM',
    );
    expect(next).toEqual({ type: 'TRIM', parameters: [''] });
    expect(changeStepType({ type: 'REGEX', parameters: ['a', 'b'] }, 'SIMPLE_CHANGE')).toEqual({
      type: 'SIMPLE_CHANGE',
    });
    expect(changeStepType({}, 'CSV_TO_JSON')).toEqual({
      type: 'CSV_TO_JSON',
      parameters: [',', '', '1'],
    });
  });

  it('defaultParameters: у типов без полей – undefined', () => {
    expect(defaultParameters('SIMPLE_CHANGE')).toBeUndefined();
    expect(defaultParameters('REGEX')).toEqual(['', '']);
    expect(defaultParameters('CHECK_NOT_SUPPORTED')).toEqual(['-1', '']);
  });

  it('setStepParam дополняет список', () => {
    expect(setStepParam({ type: 'REGEX' }, 1, 'x')).toEqual({
      type: 'REGEX',
      parameters: ['', 'x'],
    });
  });

  it('группы SNMP walk to JSON: add / remove', () => {
    const rec = { type: 'SNMP_WALK_TO_JSON', parameters: ['a', '1', '0', 'b', '2', '3'] };
    expect(addStepGroup(rec, 'SNMP_WALK_TO_JSON').parameters).toHaveLength(9);
    expect(removeStepGroup(rec, 'SNMP_WALK_TO_JSON', 0).parameters).toEqual(['b', '2', '3']);
    expect(addStepGroup({ type: 'TRIM' }, 'TRIM')).toEqual({ type: 'TRIM' });
  });

  it('fieldVisible: equals / notEquals', () => {
    const f = STEP_SPECS['PROMETHEUS_PATTERN']!.fields[2]!;
    expect(fieldVisible(f, ['', 'label'])).toBe(true);
    expect(fieldVisible(f, ['', 'sum'])).toBe(false);
  });
});

describe('липкие вкладки', () => {
  const css = readFileSync(
    path.resolve(__dirname, '../../src/webview/styles/zbx-form.css'),
    'utf8',
  );
  it('строка вкладок position: sticky с непрозрачным фоном', () => {
    const rule = /\.zbx-form \.table-forms-container > \.ui-tabs-nav \{([^}]*)\}/.exec(css)![1]!;
    expect(rule).toContain('position: sticky');
    expect(rule).toContain('top: 0');
    expect(rule).toContain('background-color: var(--vscode-editor-background)');
  });
});

describe('высота полей кода', () => {
  const css = readFileSync(
    path.resolve(__dirname, '../../src/webview/styles/zbx-form.css'),
    'utf8',
  );
  const rule = (selector: string): string => {
    const m = new RegExp(`${selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')} \\{([^}]*)\\}`).exec(
      css,
    );
    expect(m, `нет правила ${selector}`).not.toBeNull();
    return m![1]!;
  };

  it('редактор кода: по умолчанию 5 строк и вертикальный ресайз', () => {
    expect(css).toContain('--zbx-code-rows: 5;');
    const box = rule('.zbx-form .zbx-code-field .zbx-code-editor');
    expect(box).toContain('height: calc(var(--zbx-code-rows) * var(--zbx-code-line)');
    expect(box).toContain('resize: vertical');
    expect(box).toContain('overflow: hidden');
    expect(rule('.zbx-form .zbx-code-field .cm-editor')).toContain('height: 100%');
  });

  it('превью шага JavaScript: textarea на 3 строки с ресайзом', () => {
    expect(rule('.zbx-form .multilineinput-control textarea')).toContain('resize: vertical');
    expect(html([{ type: 'JAVASCRIPT', parameters: ['x'] }])).toContain('rows="3"');
  });

  it('все редакторы кода рисуются одним полем .zbx-code-field (одна высота для всех)', () => {
    const rows = (
      values: Record<string, unknown>,
      kind: Parameters<typeof layoutForKind>[0],
    ): string => renderFormHtml(layoutForKind(kind)!, values as never, { version: '8.2' });
    expect(rows({ type: 'SCRIPT' }, 'item')).toContain('data-row="script"');
    expect(rows({ type: 'BROWSER' }, 'item')).toContain('data-row="browser_script"');
    expect(rows({ type: 'CALCULATED' }, 'item')).toContain('data-lang="formula"');
    expect(rows({}, 'trigger')).toContain('data-lang="expression"');
    expect(rows({ recovery_mode: 'RECOVERY_EXPRESSION' }, 'trigger')).toContain(
      'recovery_expression',
    );
    for (const out of [rows({ type: 'SCRIPT' }, 'item'), rows({}, 'trigger')]) {
      expect(out).toContain('class="zbx-code-field');
      expect(out).toContain('rows="5"');
    }
  });
});
