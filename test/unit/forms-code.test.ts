/**
 * H2: подсветка в форме – юнит-тесты.
 *
 * Язык поля (`codeLang.ts`): те же поля, что подсвечивает H1. Токены
 * выражений/формулы (`exprTokens.ts`): маппинг на классы как у H1, ошибки
 * разбора – подчёркивание. Правка пользователя (`editors.ts`): уведомление
 * только при аннотации `userEvent` – значение не меняется без правки
 * пользователя. Markup плейсхолдеров (`render.ts`): `.zbx-code-field` +
 * textarea-фолбэк + кнопка «Открыть крупно».
 */
import { describe, expect, it } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';
import {
  codeLanguageFor,
  stepCodeLanguage,
  usesLegacySyntax,
} from '../../src/webview/form/codeLang';
import { exprHighlightTokens } from '../../src/webview/form/exprTokens';
import { isUserTransaction } from '../../src/webview/form/editors';
import { renderFormHtml, visibleRowIds } from '../../src/webview/form/render';
import { itemLayout } from '../../src/core/forms/item.layout';
import type { FormRow } from '../../docs/contracts/view';
import type { ViewUpdate } from '@codemirror/view';

const row = (over: Partial<FormRow>): FormRow => ({
  id: 'x',
  label: 'X',
  path: 'x',
  control: 'code',
  ...over,
});

describe('codeLanguageFor', () => {
  it('params: SCRIPT/BROWSER → javascript, CALCULATED → formula', () => {
    expect(codeLanguageFor(row({ path: 'params', id: 'script' }), { type: 'SCRIPT' })).toBe(
      'javascript',
    );
    expect(
      codeLanguageFor(row({ path: 'params', id: 'browser_script' }), { type: 'BROWSER' }),
    ).toBe('javascript');
    expect(codeLanguageFor(row({ path: 'params', id: 'formula' }), { type: 'CALCULATED' })).toBe(
      'formula',
    );
    expect(codeLanguageFor(row({ path: 'params' }), { type: 'ZABBIX_PASSIVE' })).toBeNull();
  });

  it('expression/recovery_expression → expression', () => {
    expect(codeLanguageFor(row({ path: 'expression', id: 'expression' }), {})).toBe('expression');
    expect(
      codeLanguageFor(row({ path: 'recovery_expression', id: 'recovery_expression' }), {}),
    ).toBe('expression');
  });

  it('query.filter.formula → formula', () => {
    expect(codeLanguageFor(row({ path: 'query.filter.formula', id: 'query_formula' }), {})).toBe(
      'formula',
    );
  });

  it('posts: post_type JSON → json, иначе null', () => {
    const posts = row({ path: 'posts', id: 'posts', control: 'textarea' });
    expect(codeLanguageFor(posts, { post_type: 'JSON' })).toBe('json');
    expect(codeLanguageFor(posts, { post_type: 'RAW' })).toBeNull();
    expect(codeLanguageFor(posts, {})).toBeNull();
  });

  it('резерв по id строки (путь не распознан)', () => {
    expect(codeLanguageFor(row({ path: 'params.custom', id: 'script' }), {})).toBe('javascript');
    expect(codeLanguageFor(row({ path: 'params.custom', id: 'query_formula' }), {})).toBe(
      'formula',
    );
    expect(codeLanguageFor(row({ path: 'description', id: 'description' }), {})).toBeNull();
  });
});

describe('stepCodeLanguage', () => {
  it('JAVASCRIPT → javascript, остальные типы – null', () => {
    expect(stepCodeLanguage({ type: 'JAVASCRIPT' })).toBe('javascript');
    expect(stepCodeLanguage({ type: 'JSONPATH' })).toBeNull();
    expect(stepCodeLanguage({})).toBeNull();
  });
});

describe('usesLegacySyntax', () => {
  it('≤5.2 – старый синтаксис, ≥5.4 – новый, неизвестно – новый', () => {
    expect(usesLegacySyntax('5.0')).toBe(true);
    expect(usesLegacySyntax('5.2')).toBe(true);
    expect(usesLegacySyntax('5.4')).toBe(false);
    expect(usesLegacySyntax('6.0')).toBe(false);
    expect(usesLegacySyntax('8.2')).toBe(false);
    expect(usesLegacySyntax(null)).toBe(false);
    expect(usesLegacySyntax(undefined)).toBe(false);
  });
});

describe('exprHighlightTokens', () => {
  it('новый синтаксис: функция, оператор, макрос', () => {
    const tokens = exprHighlightTokens('last(/h/k)>{$MAX}', {
      calculated: false,
      legacy: false,
    });
    expect(tokens.map((t) => t.cls)).toEqual([
      'zbx-tok-function',
      'zbx-tok-operator',
      'zbx-tok-macro',
    ]);
  });

  it('формула: функция, операторы, число, макрос', () => {
    const tokens = exprHighlightTokens('last(//zabbix[process,queue,avg])*100+{$SCALE}', {
      calculated: true,
      legacy: false,
    });
    const cls = tokens.map((t) => t.cls);
    expect(cls).toContain('zbx-tok-function');
    expect(cls).toContain('zbx-tok-operator');
    expect(cls).toContain('zbx-tok-number');
    expect(cls).toContain('zbx-tok-macro');
  });

  it('старый синтаксис: host/item, имя функции, оператор, число', () => {
    const tokens = exprHighlightTokens('{Zabbix server:agent.ping.last(0)}=1', {
      calculated: false,
      legacy: true,
    });
    expect(tokens.map((t) => t.cls)).toEqual([
      'zbx-tok-variable',
      'zbx-tok-variable',
      'zbx-tok-function',
      'zbx-tok-operator',
      'zbx-tok-number',
    ]);
  });

  it('ошибка разбора – подчёркивание, токены не скрываются', () => {
    const tokens = exprHighlightTokens('1 2 3', { calculated: false, legacy: false });
    expect(tokens.some((t) => t.cls === 'zbx-tok-error')).toBe(true);
    expect(tokens.some((t) => t.cls === 'zbx-tok-number')).toBe(true);
  });

  it('позиции отсортированы и не пересекаются', () => {
    const tokens = exprHighlightTokens('last(/h/k,#3)>0 and length(last(/h/k))>0', {
      calculated: false,
      legacy: false,
    });
    for (let i = 1; i < tokens.length; i += 1) {
      expect(tokens[i].start).toBeGreaterThanOrEqual(tokens[i - 1].end);
      expect(tokens[i].end).toBeGreaterThan(tokens[i].start);
    }
  });

  it('пустой текст – пустой список', () => {
    expect(exprHighlightTokens('', { calculated: false, legacy: false })).toEqual([]);
  });
});

describe('isUserTransaction', () => {
  const update = (userEvent: string | undefined): ViewUpdate =>
    ({ transactions: [{ annotation: () => userEvent }] }) as unknown as ViewUpdate;

  it('правка пользователя – уведомление, программная – нет', () => {
    expect(isUserTransaction(update('input'))).toBe(true);
    expect(isUserTransaction(update('select.pointer'))).toBe(true);
    expect(isUserTransaction(update(undefined))).toBe(false);
  });
});

describe('render: плейсхолдеры полей кода', () => {
  const opts = { version: '8.2' };

  it('SCRIPT: редактор javascript с кнопкой «Открыть крупно»', () => {
    const html = renderFormHtml(itemLayout, { type: 'SCRIPT', params: 'return 1;' }, opts);
    expect(html).toContain('class="zbx-code-field zbx-width-standard"');
    expect(html).toContain('data-path="params"');
    expect(html).toContain('data-lang="javascript"');
    expect(html).toContain('data-row="script"');
    expect(html).toContain(
      '<textarea class="zbx-code-fallback" id="script" name="params" rows="5" aria-required="true">return 1;</textarea>',
    );
    expect(html).toContain(
      '<button type="button" class="btn-icon icon-pencil js-field-edit" data-path="params" data-lang="javascript" title="Open in a separate editor">Edit</button>',
    );
    expect(html).toContain('<div class="zbx-code-editor"></div>');
  });

  it('CALCULATED: редактор формулы', () => {
    const html = renderFormHtml(itemLayout, { type: 'CALCULATED', params: 'last(//k)' }, opts);
    expect(html).toContain('data-lang="formula"');
    expect(html).toContain('data-row="formula"');
  });

  it('HTTP_AGENT + post_type JSON: posts – редактор json', () => {
    const html = renderFormHtml(
      itemLayout,
      { type: 'HTTP_AGENT', post_type: 'JSON', posts: '{"a":1}' },
      opts,
    );
    expect(html).toContain('data-path="posts"');
    expect(html).toContain('data-lang="json"');
  });

  it('post_type RAW: posts – обычная textarea', () => {
    const html = renderFormHtml(
      itemLayout,
      { type: 'HTTP_AGENT', post_type: 'RAW', posts: 'raw' },
      opts,
    );
    expect(html).not.toContain('zbx-code-field');
    expect(html).toContain('name="posts" rows="7"');
  });

  it('шаг JAVASCRIPT: поле-превью и Edit (скрипт – в отдельном окне); JSONPATH – обычный ввод', () => {
    const html = renderFormHtml(
      itemLayout,
      {
        type: 'ZABBIX_PASSIVE',
        preprocessing: [
          { type: 'JAVASCRIPT', parameters: ['return 1;\nreturn 2;'] },
          { type: 'JSONPATH', parameters: ['$.x'] },
        ],
      },
      opts,
    );
    // Встроенного редактора кода в ячейке больше нет.
    expect(html).not.toContain('zbx-code-field-cell');
    expect(html.match(/js-script-edit/g)).toHaveLength(1);
    // Поле – обычная textarea на 3 строки (правится inline, высота – ручкой), со всем скриптом.
    expect(html).toMatch(/<textarea name="parameters\[0\]" rows="3" placeholder="script"/);
    expect(html).not.toContain('readonly');
    expect(html).toContain('>return 1;\nreturn 2;</textarea>');
    expect(html).toContain('js-script-edit');
    expect(html).toMatch(/name="parameters\[0\]" value="\$\.x"/);
  });

  it('обычные поля – без плейсхолдеров', () => {
    const html = renderFormHtml(itemLayout, { type: 'ZABBIX_PASSIVE', name: 'n', key: 'k' }, opts);
    expect(html).not.toContain('zbx-code-field');
  });

  it('visibleRowIds: строки по видимости', () => {
    const ids = visibleRowIds(itemLayout, { type: 'SCRIPT', params: 'x' }, opts);
    expect(ids).toContain('script');
    expect(ids).not.toContain('formula');
    expect(ids).not.toContain('posts');
  });
});

describe('editors.ts: цвета только из темы', () => {
  it('все цветовые свойства EditorView.theme – var(--vscode-*)', () => {
    const src = fs.readFileSync(
      path.resolve(__dirname, '..', '..', 'src', 'webview', 'form', 'editors.ts'),
      'utf-8',
    );
    const props = /(color|backgroundColor|caretColor|borderLeftColor|borderColor)\s*:\s*'([^']+)'/g;
    const bad: string[] = [];
    for (const m of src.matchAll(props)) {
      if (!m[2].includes('var(--vscode-')) bad.push(`${m[1]}: ${m[2]}`);
    }
    expect(bad, `цвет не из --vscode-*: ${bad.join('; ')}`).toEqual([]);
  });
});
