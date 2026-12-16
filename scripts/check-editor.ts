/**
 * H2: headless-проверка редакторов кода при строгом CSP (npm run check:editor).
 *
 * Критерий готовности H2: «Редакторы работают при строгом CSP, значение не
 * меняется без правки пользователя». Страница предпросмотра
 * `item-preview.html?scenario=code` несёт строгий CSP (только nonce, без
 * `unsafe-inline`); проверяем:
 *
 * 1. ноль ошибок консоли (нарушения CSP Chromium логирует именно туда);
 * 2. все `<style>` в head – с nonce (CodeMirror монтирует свои через
 *    `EditorView.cspNonce`, style-mod);
 * 3. редакторы смонтированы (формула + шаг JAVASCRIPT), textarea-фолбэк
 *    скрыт;
 * 4. токены подсвечены (вычисленный цвет ≠ цвет текста);
 * 5. ввод меняет документ редактора;
 * 6. кнопка «Открыть крупно» открывает оверлей и закрывает по Escape.
 *
 * «Значение не меняется без правки пользователя» – юнит-тесты
 * `test/unit/forms-code.test.ts` (isUserTransaction) и мягкая синхронизация
 * webview (`dispatch` без `userEvent`); в предпросмотре vscode API нет.
 *
 * Запуск: npm run check:editor (собирает бандлы и запускает скрипт).
 */
import { chromium, type Browser, type LaunchOptions } from 'playwright';
import * as path from 'node:path';

const FORM_CODE_URL =
  'file://' +
  path.resolve(process.cwd(), 'src', 'webview', 'form', 'item-preview.html') +
  '?scenario=code';

// Те же fallback-флаги, что у shots.ts (песочница агента).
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

interface Check {
  name: string;
  ok: boolean;
  detail?: string;
}

async function main(): Promise<void> {
  const browser = await launch();
  const checks: Check[] = [];
  const check = (name: string, ok: boolean, detail?: string): void => {
    checks.push({ name, ok, detail });
  };
  try {
    const page = await browser.newPage();
    const consoleErrors: string[] = [];
    page.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(msg.text());
    });
    page.on('pageerror', (err) => consoleErrors.push(String(err)));
    await page.goto(FORM_CODE_URL);
    await page.waitForLoadState('load');

    // 1. CSP: violations would be logged to console.
    check('CSP: no console errors', consoleErrors.length === 0, consoleErrors.join('; '));

    // 2. All <style> in head have a nonce (no unsafe-inline).
    const styles = await page.evaluate(() =>
      Array.from(document.head.querySelectorAll('style')).map((s) => s.getAttribute('nonce')),
    );
    check(
      'CSP: all <style> in head have nonce',
      styles.length > 0 && styles.every((nonce) => nonce === 'preview'),
      JSON.stringify(styles),
    );

    // 3. Editors are mounted, fallback is hidden.
    const editors = await page.locator('.cm-editor').count();
    check('Editors are mounted (formula + step)', editors === 2, `found ${editors}`);
    const fallbackHidden = await page.evaluate(() => {
      const fields = Array.from(document.querySelectorAll('.zbx-code-field'));
      return (
        fields.length > 0 &&
        fields.every((field) => {
          const textarea = field.querySelector<HTMLTextAreaElement>('.zbx-code-fallback');
          return (
            field.classList.contains('zbx-code-mounted') &&
            textarea !== null &&
            getComputedStyle(textarea).display === 'none'
          );
        })
      );
    });
    check('textarea-fallback is hidden after mounting', fallbackHidden);

    // 4. Tokens are highlighted: computed color differs from editor text
    // color (operator is intentionally the text color – like Zabbix).
    const tokens = await page.evaluate(() => {
      const result: Record<string, { color: string; count: number }> = {};
      const els = Array.from(document.querySelectorAll<HTMLElement>('[class*="zbx-tok-"]'));
      for (const el of els) {
        const cls = el.className.split(/\s+/).find((name) => name.startsWith('zbx-tok-'));
        if (cls === undefined) continue;
        const color = getComputedStyle(el).color;
        if (cls in result) result[cls].count += 1;
        else result[cls] = { color, count: 1 };
      }
      return result;
    });
    const tokenClasses = Object.keys(tokens);
    const defaultColor = await page.evaluate(
      () => getComputedStyle(document.querySelector('.cm-content') ?? document.body).color,
    );
    const colored = tokenClasses.filter((cls) => tokens[cls].color !== defaultColor);
    check(
      'Tokens are highlighted (color differs from text)',
      colored.length >= 4,
      JSON.stringify(tokens),
    );

    // 5. Input changes the document.
    const before = await page.evaluate(
      () => document.querySelector('.zbx-code-field .cm-content')?.textContent ?? '',
    );
    await page.locator('.zbx-code-field .cm-content').first().click();
    await page.keyboard.type(' ');
    const after = await page.evaluate(
      () => document.querySelector('.zbx-code-field .cm-content')?.textContent ?? '',
    );
    check('Input changes the document', before !== '' && after !== before, `${before} -> ${after}`);

    // 6. "Open enlarged": overlay opens and closes on Escape.
    await page.locator('.zbx-code-enlarge').first().click();
    const overlayEditors = await page.locator('.zbx-code-overlay .cm-editor').count();
    check('"Open enlarged" opens the overlay', overlayEditors === 1, `found ${overlayEditors}`);
    await page.keyboard.press('Escape');
    const overlaysLeft = await page.locator('.zbx-code-overlay').count();
    check('Overlay closes on Escape', overlaysLeft === 0, `left ${overlaysLeft}`);

    // 7. CSP: still no console errors after all interactions.
    check(
      'CSP: no errors after interactions',
      consoleErrors.length === 0,
      consoleErrors.join('; '),
    );
  } finally {
    await browser.close();
  }

  let failed = 0;
  for (const c of checks) {
    console.log(
      `${c.ok ? 'PASS' : 'FAIL'}  ${c.name}${c.ok || c.detail === undefined ? '' : ` – ${c.detail}`}`,
    );
    if (!c.ok) failed += 1;
  }
  console.log(`\n${checks.length - failed}/${checks.length} checks passed.`);
  if (failed > 0) process.exitCode = 1;
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
