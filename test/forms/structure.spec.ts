/**
 * D1a: структурный тест галереи примитивов.
 *
 * Модель не умеет смотреть изображения (правило D1: «Если модель не умеет
 * смотреть изображения, сообщить об этом и опираться на структурный тест»),
 * поэтому сверка с эталоном – структурная:
 *
 * 1. zbx-form.css использует только переменные темы VS Code (--vscode-*):
 *    ни одного hex/rgb цвета вне themes.css.
 * 2. themes.css определяет только --vscode-* переменные и покрывает все,
 *    что использует zbx-form.css (шим для браузера).
 * 3. Галерея содержит все примитивы из карточки D1a (строка «подпись – поле»,
 *    звёздочка, шесть ширин, textarea, select, радиокнопки, чекбоксы, вкладки,
 *    таблица с серой шапкой, значки, Add/Remove, подсказка).
 * 4. Ключевые классы/структуры галереи есть и в эталоне docs/ui-reference/
 *    (повторение Zabbix, а не интерпретация).
 * 5. Ширины полей совпадают с ZBX_TEXTAREA_*_WIDTH из .zabbix (если клон есть).
 */
import { describe, expect, it } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';

const ROOT = path.resolve(__dirname, '..', '..');
const read = (rel: string): string => fs.readFileSync(path.join(ROOT, rel), 'utf-8');

const PRIMITIVES_CSS = read('src/webview/styles/zbx-form.css');
const THEMES_CSS = read('src/webview/styles/themes.css');
const GALLERY = read('src/webview/gallery/gallery.html');

/** Эталон: любой HTML из docs/ui-reference/. */
const REF_DIR = path.join(ROOT, 'docs', 'ui-reference');
const REFERENCE_HTML = fs
  .readdirSync(REF_DIR)
  .filter((f) => f.endsWith('.html'))
  .map((f) => read(path.join('docs', 'ui-reference', f)))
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
      const value = m[3].trim();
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
  // Классы и структуры, которые есть и в галерее, и в docs/ui-reference/.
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
