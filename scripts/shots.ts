/**
 * D1a/D1b: скриншоты формы через Playwright (npm run shots).
 *
 * Галерея примитивов: src/webview/gallery/gallery.html (file://), три темы
 * (кнопки тем на странице) → полностраничные PNG
 * docs/shots/gallery-primitives-<тема>.png. Форма Item (D1b):
 * src/webview/form/item-preview.html, вкладка за вкладкой →
 * docs/shots/item-<вкладка>-<тема>.png (эталон сверки –
 * docs/ui-reference/item-<вкладка>.png; глазами смотрит человек).
 *
 * D1c: сценарий `?scenario=d1c` того же предпросмотра (Dependent item с
 * master item, value maps и двумя шагами препроцессинга) →
 * docs/shots/item-d1c-<вкладка>-<тема>.png: на вкладке Item раскрыт список
 * multiselect master item, на Preprocessing – карточки шагов с раскрытым
 * блоком Custom on fail у второго шага.
 *
 * H2: сценарий `?scenario=code` (вычисляемый айтем: формула в `params` и
 * шаг JAVASCRIPT) при строгом CSP страницы →
 * docs/shots/item-code-<вкладка>-<тема>.png: редакторы кода с подсветкой.
 *
 * Запуск: npm run shots (собирает и запускает скрипт).
 */
import { chromium, type Browser, type LaunchOptions } from 'playwright';
import * as fs from 'node:fs';
import * as path from 'node:path';

const OUT_DIR = path.resolve(process.cwd(), 'docs', 'shots');
const GALLERY_URL =
  'file://' + path.resolve(process.cwd(), 'src', 'webview', 'gallery', 'gallery.html');
const FORM_URL =
  'file://' + path.resolve(process.cwd(), 'src', 'webview', 'form', 'item-preview.html');
const FORM_D1C_URL = FORM_URL + '?scenario=d1c';
const FORM_CODE_URL = FORM_URL + '?scenario=code';
const THEMES = ['light', 'dark', 'hc-dark'] as const;
/** Вкладки формы Item (D1b): id панели → имя вкладки для PNG. */
const FORM_TABS: [string, string][] = [
  ['item-tab', 'Item'],
  ['tags-tab', 'Tags'],
  ['processing-tab', 'Preprocessing'],
];
/** D1c: вкладки сценария с вложенными блоками. */
const FORM_D1C_TABS: [string, string][] = [
  ['item-tab', 'Item'],
  ['processing-tab', 'Preprocessing'],
];
/** H2: вкладки сценария с полями кода. */
const FORM_CODE_TABS: [string, string][] = [
  ['item-tab', 'Item'],
  ['processing-tab', 'Preprocessing'],
];

// В песочнице агента Chromium без этих флагов падает (kill EPERM); в обычном
// терминале работает первый вариант.
const LAUNCH_ATTEMPTS: LaunchOptions[] = [
  {},
  { args: ['--no-sandbox'] },
  { args: ['--no-sandbox', '--disable-crash-reporter', '--single-process'] },
];

async function launch(): Promise<Browser> {
  let lastError: unknown = null;
  for (const opts of LAUNCH_ATTEMPTS) {
    try {
      return await chromium.launch(opts);
    } catch (err) {
      lastError = err;
    }
  }
  throw new Error(`Chromium не запускается: ${String(lastError)}`);
}

async function main(): Promise<void> {
  fs.mkdirSync(OUT_DIR, { recursive: true });

  const browser = await launch();
  try {
    const context = await browser.newContext({ viewport: { width: 1200, height: 900 } });
    const page = await context.newPage();
    await page.goto(GALLERY_URL);
    await page.waitForLoadState('load');

    for (const theme of THEMES) {
      await page.click(`[data-theme-btn="${theme}"]`);
      await page.waitForTimeout(200);
      const out = path.join(OUT_DIR, `gallery-primitives-${theme}.png`);
      await page.screenshot({ path: out, fullPage: true });
      console.log(`gallery/primitives/${theme} -> ${path.relative(process.cwd(), out)}`);
    }

    // D1b: форма Item – каждая вкладка в каждой теме.
    await page.goto(FORM_URL);
    await page.waitForLoadState('load');
    for (const theme of THEMES) {
      await page.click(`[data-theme-btn="${theme}"]`);
      await page.waitForTimeout(200);
      for (const [tabId, tabName] of FORM_TABS) {
        await page.click(`a[href="#${tabId}"]`);
        await page.waitForTimeout(100);
        const out = path.join(OUT_DIR, `item-${tabName}-${theme}.png`);
        await page.screenshot({ path: out, fullPage: true });
        console.log(`item/${tabName}/${theme} -> ${path.relative(process.cwd(), out)}`);
      }
      await page.click('a[href="#item-tab"]');
    }

    // D1c: сценарий с вложенными блоками – Item (раскрытый список master
    // item) и Preprocessing (карточки шагов, Custom on fail раскрыт).
    await page.goto(FORM_D1C_URL);
    await page.waitForLoadState('load');
    for (const theme of THEMES) {
      await page.click(`[data-theme-btn="${theme}"]`);
      await page.waitForTimeout(200);
      for (const [tabId, tabName] of FORM_D1C_TABS) {
        await page.click(`a[href="#${tabId}"]`);
        await page.waitForTimeout(100);
        if (tabId === 'item-tab') {
          await page.click('#master_item');
          await page.waitForTimeout(100);
        }
        const out = path.join(OUT_DIR, `item-d1c-${tabName}-${theme}.png`);
        await page.screenshot({ path: out, fullPage: true });
        console.log(`item-d1c/${tabName}/${theme} -> ${path.relative(process.cwd(), out)}`);
      }
      await page.click('a[href="#item-tab"]');
    }

    // H2: сценарий с полями кода – формула (Item) и шаг JAVASCRIPT
    // (Preprocessing); строгий CSP страницы (nonce).
    await page.goto(FORM_CODE_URL);
    await page.waitForLoadState('load');
    for (const theme of THEMES) {
      await page.click(`[data-theme-btn="${theme}"]`);
      await page.waitForTimeout(200);
      for (const [tabId, tabName] of FORM_CODE_TABS) {
        await page.click(`a[href="#${tabId}"]`);
        await page.waitForTimeout(100);
        const out = path.join(OUT_DIR, `item-code-${tabName}-${theme}.png`);
        await page.screenshot({ path: out, fullPage: true });
        console.log(`item-code/${tabName}/${theme} -> ${path.relative(process.cwd(), out)}`);
      }
      await page.click('a[href="#item-tab"]');
    }

    await context.close();
  } finally {
    await browser.close();
  }

  console.log('Done.');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
