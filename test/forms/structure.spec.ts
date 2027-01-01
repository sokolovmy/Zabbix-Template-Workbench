/**
 * Структурный тест галереи примитивов. структурный тест формы
 * Item (последовательность «подпись – тип элемента» против эталона
 * test/reference/ui/item-<вкладка>.html для тех же данных; допустимые
 * расхождения – test/reference/forms/item.diff.md). карточка шага препроцессинга
 * против эталонного template и отсутствие модальных окон в коде webview.
 *
 * Модель не умеет смотреть изображения («Если модель не умеет
 * смотреть изображения, сообщить об этом и опираться на структурный тест»),
 * поэтому сверка с эталоном – структурная:
 *
 * 1. zbx-form.css использует только переменные темы VS Code (--vscode-*):
 *    ни одного hex/rgb цвета вне themes.css.
 * 2. themes.css определяет только --vscode-* переменные и покрывает все,
 *    что использует zbx-form.css (шим для браузера).
 * 3. Галерея содержит все примитивы из карточки (строка «подпись – поле»,
 *    звёздочка, шесть ширин, textarea, select, радиокнопки, чекбоксы, вкладки,
 *    таблица с серой шапкой, значки, Add/Remove, подсказка).
 * 4. Ключевые классы/структуры галереи есть и в эталоне test/reference/ui/
 *    (повторение Zabbix, а не интерпретация).
 * 5. Ширины полей совпадают с ZBX_TEXTAREA_*_WIDTH из .zabbix (если клон есть).
 */
import { describe, expect, it } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { itemLayout } from '../../src/core/forms/item.layout';
import { renderFormHtml } from '../../src/webview/form/render';
import { itemMock, itemMockOptions } from '../../src/webview/form/item.mock';
import { itemMockD1c, itemMockD1cOptions } from '../../src/webview/form/item.mock-d1c';

const ROOT = path.resolve(__dirname, '..', '..');
const read = (rel: string): string => fs.readFileSync(path.join(ROOT, rel), 'utf-8');

const PRIMITIVES_CSS = read('src/webview/styles/zbx-form.css');
const THEMES_CSS = read('src/webview/styles/themes.css');
const GALLERY = read('src/webview/gallery/gallery.html');

/** Эталон: любой HTML из test/reference/ui/. */
const REF_DIR = path.join(ROOT, 'test', 'reference', 'ui');
const REFERENCE_HTML = fs
  .readdirSync(REF_DIR)
  .filter((f) => f.endsWith('.html'))
  .map((f) => read(path.join('test', 'reference', 'ui', f)))
  .join('\n');

describe('zbx-form.css: только --vscode-* цвета', () => {
  const COLOR_PROPS =
    /(^|[;{\s])(color|background|background-color|border|border-color|border-top|border-bottom|border-left|border-right|outline|box-shadow|fill|stroke|text-decoration-color)\s*:\s*([^;}]+)/g;

  const ALLOWED = /^(transparent|currentcolor|none|inherit|unset|initial|0)\b/i;

  it('в color-свойствах нет hex и rgb/hsl', () => {
    const bad: string[] = [];
    for (const m of PRIMITIVES_CSS.matchAll(COLOR_PROPS)) {
      const value = m[3].trim();
      if (ALLOWED.test(value)) continue;
      if (/#|[0-9]+\s*,|\brgba?\(|\bhsla?\(/i.test(value)) bad.push(`${m[2]}: ${value}`);
    }
    expect(bad, `цвет не из --vscode-*: ${bad.join('; ')}`).toEqual([]);
  });

  it('все color-значения ссылаются на var(--vscode-*)', () => {
    // border: 1px solid – шортхенд без цвета (цвет задаётся отдельным свойством).
    const WIDTH_STYLE_ONLY =
      /^\d+(\.\d+)?(px|em|rem)?\s+(solid|dashed|dotted|double|groove|ridge|inset|outset|none|hidden)$/i;
    const bad: string[] = [];
    for (const m of PRIMITIVES_CSS.matchAll(COLOR_PROPS)) {
      // Prettier может перенести `var(…)` на несколько строк.
      const value = m[3].trim().replace(/\(\s+/g, '(');
      if (ALLOWED.test(value) || WIDTH_STYLE_ONLY.test(value)) continue;
      if (!value.includes('var(--vscode-')) bad.push(`${m[2]}: ${value}`);
    }
    expect(bad, `цвет без --vscode-*: ${bad.join('; ')}`).toEqual([]);
  });
});

describe('themes.css: шим только из --vscode-*', () => {
  it('определяет только переменные --vscode-*', () => {
    const bad: string[] = [];
    for (const m of THEMES_CSS.matchAll(/(--[a-zA-Z-]+)\s*:/g)) {
      if (!m[1].startsWith('--vscode-')) bad.push(m[1]);
    }
    expect(bad).toEqual([]);
  });

  it('покрывает все переменные, используемые примитивами', () => {
    const used = new Set(
      [...PRIMITIVES_CSS.matchAll(/var\((--vscode-[A-Za-z-]+)/g)].map((m) => m[1]),
    );
    const defined = new Set(
      [...THEMES_CSS.matchAll(/(--vscode-[A-Za-z-]+)\s*:/g)].map((m) => m[1]),
    );
    const missing = [...used].filter((v) => !defined.has(v));
    expect(missing, `нет в шиме: ${missing.join(', ')}`).toEqual([]);
  });
});

describe('галерея: все примитивы D1a', () => {
  const REQUIRED: [string, RegExp][] = [
    ['сетка «подпись – поле»', /class="form-grid"/],
    ['подпись обязательного поля', /class="form-label-asterisk"/],
    ['ячейка поля', /class="form-field"/],
    ['textarea', /<textarea[^>]*rows="7"/],
    ['select', /<select[^>]*>/],
    ['группа радиокнопок', /class="radio-list-control"/],
    ['выбранная радиокнопка', /type="radio"[^>]*checked/],
    ['отключённая радиокнопка', /type="radio"[^>]*disabled/],
    ['чекбокс', /class="checkbox-radio"/],
    ['включённый чекбокс', /type="checkbox"[^>]*checked/],
    ['отключённый чекбокс', /type="checkbox"[^>]*disabled/],
    ['вкладки', /class="ui-tabs-nav"/],
    ['активная вкладка', /ui-tabs-active/],
    ['якорь вкладки', /class="ui-tabs-anchor"/],
    ['таблица', /<table/],
    ['серая шапка (th)', /<th[^>]*>/],
    ['строка таблицы', /class="form_row"/],
    ['кнопка Remove в строке', /class="btn-link element-table-remove"/],
    ['ссылка Add', /class="btn-link element-table-add"/],
    ['значок перетаскивания', /class="drag-icon"/],
    ['ячейка перетаскивания', /class="td-drag-icon"/],
    ['основная кнопка', /class="btn"/],
    ['вторичная кнопка', /class="btn-grey"/],
    ['кнопка-значок', /class="btn-icon/],
    ['значок справки', /icon-help/],
    ['значок удаления', /icon-remove/],
    ['значок правки', /icon-pencil/],
    ['значок предупреждения', /icon-warning/],
    ['подсказка', /class="form-fields-hint"/],
    ['демо узкой панели', /class="gallery-narrow"/],
  ];

  it.each(REQUIRED)('содержит: %s', (_name, re) => {
    expect(GALLERY, `примитив не найден: ${_name}`).toMatch(re);
  });

  it('узка панель: container query в примитивах', () => {
    expect(PRIMITIVES_CSS).toContain('@container zbx-form (max-width: 600px)');
  });

  it('шесть стандартных ширин (75/150/270/453/540 px + 100%)', () => {
    for (const w of ['75px', '150px', '270px', '453px', '540px', '100%']) {
      expect(GALLERY, `нет ширины ${w}`).toContain(`width: ${w}`);
    }
  });

  it('три кнопки тем', () => {
    for (const t of ['light', 'dark', 'hc-dark']) {
      expect(GALLERY).toContain(`data-theme-btn="${t}"`);
    }
  });
});

describe('галерея повторяет эталон Zabbix', () => {
  // Классы и структуры, которые есть и в галерее, и в test/reference/ui/.
  const SHARED: [string, string][] = [
    ['form-grid', 'class="form-grid"'],
    ['звёздочка обязательных', 'form-label-asterisk'],
    ['радиокнопки соединённые', 'radio-list-control'],
    ['чекбокс', 'checkbox-radio'],
    ['вкладки', 'ui-tabs-nav'],
    ['вкладка-якорь', 'ui-tabs-anchor'],
    ['активная вкладка', 'ui-tabs-active'],
    ['таблица формы', 'table-forms-separator'],
    ['таблица тегов', 'tags-table'],
    ['Remove в строке', 'element-table-remove'],
    ['Add под строками', 'element-table-add'],
    ['значок перетаскивания', 'drag-icon'],
    ['серая шапка th', '<th'],
    ['кнопка-ссылка', 'btn-link'],
    ['серая кнопка', 'btn-grey'],
    ['кнопка-значок', 'btn-icon'],
  ];

  it.each(SHARED)('есть в эталоне: %s', (_name, needle) => {
    expect(GALLERY, `нет в галерее: ${_name}`).toContain(needle);
    expect(REFERENCE_HTML, `нет в эталоне: ${_name}`).toContain(needle);
  });
});

describe('ширины совпадают с defines.inc.php', () => {
  const DEFINES = '.zabbix/ui/include/defines.inc.php';

  it('ZBX_TEXTAREA_*_WIDTH = 75/150/270/453/540', (ctx) => {
    const file = path.join(ROOT, DEFINES);
    if (!fs.existsSync(file)) {
      ctx.skip();
      return;
    }
    const src = fs.readFileSync(file, 'utf-8');
    const expectWidth = (name: string, px: string): void => {
      const m = src.match(new RegExp(`define\\('ZBX_TEXTAREA_${name}_WIDTH',\\s*(\\d+)\\)`));
      expect(m, `нет константы ZBX_TEXTAREA_${name}_WIDTH`).not.toBeNull();
      expect(m![1]).toBe(String(Number(px.replace('px', ''))));
      expect(GALLERY).toContain(`width: ${px}`);
    };
    expectWidth('TINY', '75px');
    expectWidth('SMALL', '150px');
    expectWidth('MEDIUM', '270px');
    expectWidth('STANDARD', '453px');
    expectWidth('BIG', '540px');
  });
});

/**
 * Структурный тест формы Item – последовательность «подпись – тип
 * элемента» из эталона test/reference/ui/item-<вкладка>.html (capture
 * Zabbix 8.2.0alpha1, айтем «Available memory») против нашей формы для тех
 * же данных (моки item.mock.ts). Допустимые расхождения –
 * test/reference/forms/item.diff.md (фильтры REFERENCE_ONLY/OUR_ONLY/TYPE_ALLOWS
 * ниже кодируют именно их).
 */
describe('item: структура совпадает с эталоном', () => {
  const REF_FILES: Record<string, string> = {
    'item-tab': 'item-Item.html',
    'tags-tab': 'item-Tags.html',
    'processing-tab': 'item-Preprocessing.html',
  };
  const TAB_LABELS: Record<string, string> = {
    'item-tab': 'Item',
    'tags-tab': 'Tags',
    'processing-tab': 'Preprocessing',
  };

  const rendered = renderFormHtml(itemLayout, itemMock, {
    options: itemMockOptions,
    version: '8.2',
  });

  /** Строки, которые есть в эталоне, но не в нашей форме (item.diff.md). */
  const REFERENCE_ONLY: Record<string, string[]> = {
    'item-tab': ['Parent items', 'Host interface'],
    'tags-tab': [],
    'processing-tab': [],
  };
  /** Строки, которые есть в нашей форме, но не в эталоне (item.diff.md). */
  const OUR_ONLY: Record<string, string[]> = {
    'item-tab': [],
    'tags-tab': [],
    'processing-tab': ['Type of information'],
  };
  /** [подпись, тип в эталоне, тип у нас] – расхождения контролов. */
  const TYPE_ALLOWS: Record<string, [string, string, string][]> = {
    'item-tab': [
      ['Timeout', 'radio', 'text'],
      ['History', 'radio', 'text'],
      ['Trends', 'radio', 'text'],
      // Выбор объекта – multiselect с поиском (как в Zabbix).
      ['Value mapping', 'multiselect', 'multiselect'],
    ],
    'tags-tab': [],
    'processing-tab': [],
  };

  interface FormPair {
    label: string;
    type: string;
    required: boolean;
  }

  /** Тип контрола по маркерам (эталон и наша разметка – одни классы). */
  const classifyControl = (window: string): string => {
    // Timeout/History/Trends: переключатель режима + текстовое поле.
    if (/zbx-mode-field/.test(window)) return 'text';
    if (/radio-list-control|data-field-type="radio-list"/.test(window)) return 'radio';
    if (/class="checkbox-radio"/.test(window)) return 'checkbox';
    if (/multiselect/.test(window)) return 'multiselect';
    if (/<table|data-field-type="set"/.test(window)) return 'table';
    if (/z-textarea-flexible[^>]*\bsingleline/.test(window)) return 'text';
    if (/<select|data-field-type="z-select"/.test(window)) return 'select';
    if (/z-textarea-flexible/.test(window)) return 'textarea';
    if (/<textarea/.test(window)) return 'textarea';
    if (/type="number"/.test(window)) return 'number';
    if (/type="text"/.test(window)) return 'text';
    if (/type="radio"/.test(window)) return 'radio';
    return 'other';
  };

  /**
   * Пары «подпись – тип элемента» видимых строк: `<label>…</label>` сразу
   * перед `<div class="form-field">`. Содержимое подписи не может содержать
   * `</label>` (иначе ленивый поиск «переползает» на следующие подписи).
   * Скрытые строки (display:none / display-none) и подписи без текста
   * пропускаются; `<template>` и `<script>` вырезаются (в них разметка
   * динамических строк).
   */
  const extractPairs = (html: string): FormPair[] => {
    const clean = html
      .replace(/<template[\s\S]*?<\/template>/g, '')
      .replace(/<script[\s\S]*?<\/script>/g, '');
    const re =
      /<label([^>]*)>((?:(?!<\/label>)[\s\S])*)<\/label>\s*<div class="form-field"([^>]*)>/g;
    const matches = [...clean.matchAll(re)];
    return matches
      .map((m, i): FormPair & { hidden: boolean } => {
        const start = m.index ?? 0;
        const end = i + 1 < matches.length ? (matches[i + 1].index ?? clean.length) : clean.length;
        return {
          label: m[2].replace(/<[^>]*>/g, '').trim(),
          type: classifyControl(clean.slice(start, Math.min(end, start + 6000))),
          required: /form-label-asterisk/.test(m[1]),
          hidden:
            /display:\s*none/.test(m[1]) ||
            /display:\s*none/.test(m[3]) ||
            /display-none/.test(m[1]) ||
            /display-none/.test(m[3]),
        };
      })
      .filter((p) => p.label.length > 0 && !p.hidden)
      .map(({ label, type, required }) => ({ label, type, required }));
  };

  /** Контент активной панели вкладки (aria-hidden="false") – эталон. */
  const activePanel = (html: string, tabId: string): string => {
    const open = new RegExp(`<div id="${tabId}"[^>]*aria-hidden="false"`).exec(html);
    expect(open, `вкладка ${tabId} не активна в эталоне`).not.toBeNull();
    const rest = html.slice(open?.index ?? 0);
    const next = rest.slice(1).search(/<div id="(item|tags|processing)-tab"/);
    return next < 0 ? rest : rest.slice(0, next + 1);
  };

  /** Контент панели вкладки в нашей разметке (все панели отрисованы сразу). */
  const panelOf = (html: string, tabId: string): string => {
    const open = new RegExp(`<div id="${tabId}"[^>]*>`).exec(html);
    expect(open, `панель ${tabId} не найдена`).not.toBeNull();
    const rest = html.slice(open?.index ?? 0);
    const next = rest.slice(1).search(/<div id="(item|tags|processing)-tab"/);
    return next < 0 ? rest : rest.slice(0, next + 1);
  };

  const referencePairs = (tabId: string): FormPair[] =>
    extractPairs(
      activePanel(read(path.join('test', 'reference', 'ui', REF_FILES[tabId])), tabId),
    ).filter((p) => !REFERENCE_ONLY[tabId].includes(p.label));

  const ourPairs = (tabId: string): FormPair[] =>
    extractPairs(panelOf(rendered, tabId)).filter((p) => !OUR_ONLY[tabId].includes(p.label));

  /** Тип эталона приводится к нашему через TYPE_ALLOWS; несовпадение – падение. */
  const normalizeReference = (tabId: string, pairs: FormPair[]): FormPair[] =>
    pairs.map((pair) => {
      const allow = TYPE_ALLOWS[tabId].find((a) => a[0] === pair.label);
      if (!allow) {
        return pair;
      }
      expect(pair.type, `эталон: ${pair.label} ≠ ${allow[1]}`).toBe(allow[1]);
      return { ...pair, type: allow[2] };
    });

  it('названия вкладок совпадают с эталоном', () => {
    const ref = read(path.join('test', 'reference', 'ui', 'item-Item.html'));
    const refTabs = [...ref.matchAll(/class="ui-tabs-anchor"[^>]*>([^<]+)<\/a>/g)].map((m) => m[1]);
    const ourTabs = [...rendered.matchAll(/class="ui-tabs-anchor"[^>]*>([^<]+)<\/a>/g)].map(
      (m) => m[1],
    );
    expect(ourTabs).toEqual(refTabs);
    expect(ourTabs).toEqual(Object.values(TAB_LABELS));
  });

  it.each(Object.keys(REF_FILES))(
    'вкладка %s: последовательность «подпись – тип элемента»',
    (tabId) => {
      expect(ourPairs(tabId)).toEqual(normalizeReference(tabId, referencePairs(tabId)));
    },
  );

  it('обязательные строки (звёздочки) совпадают с эталоном', () => {
    for (const tabId of Object.keys(REF_FILES)) {
      const ref = referencePairs(tabId)
        .filter((p) => p.required)
        .map((p) => p.label);
      const our = ourPairs(tabId)
        .filter((p) => p.required)
        .map((p) => p.label);
      expect(our, `вкладка ${tabId}`).toEqual(ref);
    }
  });

  it('моки – те же данные, что в эталоне', () => {
    const ref = read(path.join('test', 'reference', 'ui', 'item-Item.html'));
    expect(itemMock.name).toBe('Available memory');
    expect(ref).toContain('value="Available memory"');
    expect(ref).toContain('value="vm.memory.size[available]"');
    expect(ref).toContain('value="1m"');
    expect(ref).toContain('value="31d"');
    expect(ref).toContain('value="365d"');
    expect(read(path.join('test', 'reference', 'ui', 'item-Tags.html'))).toContain(
      'value="component"',
    );
  });
});

/**
 * Структурная сверка вложенных блоков. Карточка шага препроцессинга
 * сверяется с эталонным `<template class="js-preprocessing-steps-tmpl">` из
 * `item-Preprocessing.html` (порядок структурных классов – те же имена, что
 * в PHP-партиале `item.edit.preprocessing.tab.php`); код webview не содержит
 * модальных окон.
 */
describe('D1c: вложенные блоки без диалогов', () => {
  const STEP_TEMPLATE =
    /<template[^>]*class="js-preprocessing-steps-tmpl"[^>]*>([\s\S]*?)<\/template>/;
  const STRUCTURAL_CLASSES = [
    'preprocessing-list-item',
    'preprocessing-step',
    'drag-icon',
    'list-numbered-item',
    'step-name',
    'step-parameters',
    'step-on-fail',
    'checkbox-radio',
    'step-action',
    'on-fail-options',
  ];

  /** Последовательность STRUCTURAL_CLASSES в документе (по class="…"). */
  const classSeq = (html: string): string[] => {
    const seq: string[] = [];
    for (const match of html.matchAll(/class="([^"]*)"/g)) {
      for (const name of match[1].split(/\s+/)) {
        if (STRUCTURAL_CLASSES.includes(name)) {
          seq.push(name);
        }
      }
    }
    return seq;
  };

  const renderedD1c = (): string =>
    renderFormHtml(itemLayout, itemMockD1c, { options: itemMockD1cOptions, version: '8.2' });

  it('карточка шага повторяет порядок классов эталонного template', () => {
    const tmpl = STEP_TEMPLATE.exec(
      read(path.join('test', 'reference', 'ui', 'item-Preprocessing.html')),
    );
    expect(tmpl, 'template js-preprocessing-steps-tmpl не найден в эталоне').not.toBeNull();
    const our = renderedD1c();
    // Второй шаг (JSONPATH): у JavaScript нет «Custom on fail» (схема 8.2), у JSONPATH есть.
    const first = our.indexOf('<li class="preprocessing-list-item"');
    const start = our.indexOf('<li class="preprocessing-list-item"', first + 1);
    expect(start, 'карточек шагов меньше двух').toBeGreaterThan(first);
    expect(classSeq(our.slice(start, our.indexOf('</li>', start) + 5))).toEqual(classSeq(tmpl![1]));
  });

  it('список шагов без шапки-артефакта: подпись у чекбокса, подвал на месте', () => {
    const our = renderedD1c();
    expect(our).not.toContain('<div class="step-name">Name</div>');
    expect(our).not.toContain('<div class="step-parameters">Parameters</div>');
    expect(our).not.toContain('<div class="step-action">Actions</div>');
    expect(our).toContain('Custom on fail</label>');
    expect(our).toContain('preprocessing-list-foot');
  });

  it('в коде webview нет модальных окон', () => {
    const dir = path.join(ROOT, 'src', 'webview');
    const files: string[] = [];
    const walk = (d: string): void => {
      for (const entry of fs.readdirSync(d, { withFileTypes: true })) {
        const full = path.join(d, entry.name);
        if (entry.isDirectory()) {
          walk(full);
        } else if (/\.(ts|html|css)$/.test(entry.name)) {
          files.push(full);
        }
      }
    };
    walk(dir);
    expect(files.length).toBeGreaterThan(0);
    // Запрещены модальные окна в коде: теги <dialog>, showModal(), классы
    // диалогов Zabbix. Ссылки на SCSS-источники в комментариях
    // (_overlay-dialogue.scss) – не код.
    const FORBIDDEN =
      /<dialog\b|\bshowModal\s*\(|dialogue_class|class="[^"]*(overlay-dialogue|modal-popup)/;
    const bad = files.filter((f) => FORBIDDEN.test(fs.readFileSync(f, 'utf-8')));
    expect(bad.map((f) => path.relative(ROOT, f))).toEqual([]);
  });
});
