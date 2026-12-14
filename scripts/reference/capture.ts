/**
 * R0b: Снимок эталона интерфейса Zabbix через Playwright.
 *
 * Открывает формы объектов, проходит все вкладки, сохраняет PNG + outerHTML
 * в docs/ui-reference/. Для Item и Discovery rule перебирает значения «Type»
 * и сохраняет видимость строк в docs/ui-reference/visibility/<форма>.json.
 * Раскрывает диалог override.
 *
 * Запуск: npm run reference (человек, в обычном терминале).
 */
/// <reference lib="dom" />
import { chromium, type Browser, type Page } from 'playwright';
import * as fs from 'node:fs';
import * as path from 'node:path';

const BASE_URL = process.env.ZBX_URL ?? 'http://localhost:8080';
const USER = process.env.ZBX_USER ?? 'Admin';
const PASS = process.env.ZBX_PASS ?? 'zabbix';
const OUT_DIR = path.resolve(process.cwd(), 'docs', 'ui-reference');
const VIS_DIR = path.join(OUT_DIR, 'visibility');

interface FormSpec {
  name: string;
  tabs: string[];
  hasTypeField: boolean;
}

const FORMS: FormSpec[] = [
  { name: 'item', tabs: ['Item', 'Tags', 'Preprocessing'], hasTypeField: true },
  {
    name: 'item-prototype',
    tabs: ['Item prototype', 'Tags', 'Preprocessing'],
    hasTypeField: true,
  },
  {
    name: 'trigger',
    tabs: ['Trigger', 'Dependencies', 'Tags', 'Advanced'],
    hasTypeField: false,
  },
  {
    name: 'trigger-prototype',
    tabs: ['Trigger prototype', 'Dependencies', 'Tags', 'Advanced'],
    hasTypeField: false,
  },
  {
    name: 'template',
    tabs: ['Template', 'Tags', 'Macros', 'Value mapping'],
    hasTypeField: false,
  },
  { name: 'discovery-rule', tabs: [], hasTypeField: false },
  {
    name: 'host-prototype',
    tabs: ['Host', 'IPMI', 'Macros', 'Inventory', 'Encryption'],
    hasTypeField: false,
  },
];

function ensureDir(dir: string): void {
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
}

async function login(page: Page): Promise<void> {
  await page.goto(`${BASE_URL}/index.php`);
  await page.waitForSelector('#name');
  await page.fill('#name', USER);
  await page.fill('#password', PASS);
  await page.click('#enter');
  await page.waitForURL('**/zabbix.php**');
}

async function getZabbixVersion(page: Page): Promise<string> {
  const footer = page.locator('footer');
  const text = (await footer.textContent()) ?? '';
  const match = text.match(/Zabbix\s+([\d.]+[a-z0-9]*)/i);
  return match ? match[1] : 'unknown';
}

async function findFirstLink(page: Page, selector: string): Promise<string | null> {
  const loc = page.locator(selector).first();
  if ((await loc.count()) === 0) return null;
  const href = await loc.getAttribute('href');
  if (!href) return null;
  if (href.startsWith('http')) return href;
  if (href.startsWith('/')) return `${BASE_URL}${href}`;
  return `${BASE_URL}/${href}`;
}

async function captureForm(page: Page, spec: FormSpec, url: string): Promise<void> {
  await page.goto(url);
  await page.waitForSelector('[role="dialog"]', { timeout: 15000 });
  await page.waitForTimeout(1000);

  if (spec.tabs.length === 0) {
    const pngPath = path.join(OUT_DIR, `${spec.name}.png`);
    const htmlPath = path.join(OUT_DIR, `${spec.name}.html`);
    await page.screenshot({ path: pngPath, fullPage: true });
    const html = await page.content();
    fs.writeFileSync(htmlPath, html, 'utf-8');
    console.log(`  ${spec.name}`);
    return;
  }

  for (const tab of spec.tabs) {
    const tabLink = page.locator(`[role="tab"] a:has-text("${tab}")`).first();
    if ((await tabLink.count()) > 0) {
      await tabLink.click();
      await page.waitForTimeout(500);
    }

    const safeTab = tab.replace(/[^a-zA-Z0-9_-]/g, '_');
    const pngPath = path.join(OUT_DIR, `${spec.name}-${safeTab}.png`);
    const htmlPath = path.join(OUT_DIR, `${spec.name}-${safeTab}.html`);

    await page.screenshot({ path: pngPath, fullPage: true });
    const html = await page.content();
    fs.writeFileSync(htmlPath, html, 'utf-8');
    console.log(`  ${spec.name}/${tab}`);
  }

  if (spec.hasTypeField) {
    await captureTypeVisibility(page, spec);
  }
}

async function captureTypeVisibility(page: Page, spec: FormSpec): Promise<void> {
  const typeSelect = page.locator('[role="dialog"] [name="type"]').first();
  if ((await typeSelect.count()) === 0) {
    console.warn(`  ${spec.name}: no type field found`);
    return;
  }

  const options = await page.evaluate(() => {
    const sel = document.querySelector('[role="dialog"] [name="type"]');
    if (!sel) return [];
    const lis = sel.querySelectorAll('ul.list li');
    return Array.from(lis).map((li) => ({
      value: li.getAttribute('value') ?? '',
      label: li.getAttribute('title') ?? li.textContent?.trim() ?? '',
    }));
  });

  const visibility: { value: string; label: string; visibleRows: string[] }[] = [];

  for (const opt of options) {
    await page.evaluate((val) => {
      const sel = document.querySelector('[role="dialog"] [name="type"]');
      if (!sel) return;
      const li = sel.querySelector(`ul.list li[value="${val}"]`);
      if (li) (li as HTMLElement).click();
    }, opt.value);
    await page.waitForTimeout(500);

    // CViewSwitcher скрывает строки формы через display:none на label/field
    // (id вида js-item-url-label); offsetParent === null ловит скрытые элементы
    // и неактивные вкладки. Ревизия F1: старый селектор tr/[class*="row"]
    // собирал текст таблиц и одинаковый мусор для всех типов.
    const rows = await page.evaluate(() => {
      const dialog = document.querySelector('[role="dialog"]');
      if (!dialog) return [];
      const out: string[] = [];
      const panels = dialog.querySelectorAll('[role="tabpanel"]');
      for (const panel of Array.from(panels)) {
        if ((panel as HTMLElement).offsetParent === null) continue;
        const labels = panel.querySelectorAll('[id^="js-item-"][id$="-label"]');
        for (const label of Array.from(labels)) {
          if ((label as HTMLElement).offsetParent !== null) out.push(label.id);
        }
      }
      return out;
    });

    visibility.push({ value: opt.value, label: opt.label, visibleRows: rows });
  }

  const visPath = path.join(VIS_DIR, `${spec.name}.json`);
  fs.writeFileSync(visPath, JSON.stringify(visibility, null, 2), 'utf-8');
  console.log(`  ${spec.name} visibility (${visibility.length} types)`);
}

async function captureOverride(page: Page, url: string): Promise<void> {
  await page.goto(url);
  await page.waitForSelector('[role="dialog"]', { timeout: 15000 });
  await page.waitForTimeout(1000);

  const overrideBtn = page.locator('[role="dialog"] button:has-text("Override")').first();
  if ((await overrideBtn.count()) === 0) {
    console.warn('  No override button found');
    return;
  }

  await overrideBtn.click();
  await page.waitForTimeout(1500);

  const pngPath = path.join(OUT_DIR, 'item-override.png');
  const htmlPath = path.join(OUT_DIR, 'item-override.html');
  await page.screenshot({ path: pngPath, fullPage: true });
  const html = await page.content();
  fs.writeFileSync(htmlPath, html, 'utf-8');
  console.log('  item/override');

  await page.keyboard.press('Escape');
  await page.waitForTimeout(500);
}

async function main(): Promise<void> {
  ensureDir(OUT_DIR);
  ensureDir(VIS_DIR);

  let browser: Browser;
  try {
    browser = await chromium.launch();
  } catch {
    console.error('Chromium failed, trying system Chrome...');
    try {
      browser = await chromium.launch({ channel: 'chrome' });
    } catch (err2) {
      console.error('Both Chromium and Chrome failed to launch.');
      console.error('Run in a normal terminal: npm run reference');
      console.error(String(err2));
      process.exit(1);
    }
  }

  try {
    const context = await browser.newContext({ viewport: { width: 1400, height: 900 } });
    const page = await context.newPage();

    await login(page);
    const version = await getZabbixVersion(page);
    console.log(`Zabbix version: ${version}`);

    const formUrls: Record<string, string> = {};

    // Item.
    await page.goto(`${BASE_URL}/zabbix.php?action=item.list&context=host`);
    await page.waitForLoadState('networkidle');
    await page.waitForTimeout(2000);
    const itemLink = await findFirstLink(page, 'a[href*="popup=item.edit"]');
    if (itemLink) formUrls['item'] = itemLink;

    // LLD rule (template context, has item prototypes).
    await page.goto(
      `${BASE_URL}/zabbix.php?action=lldrule.list&filter_set=1&filter_hostids[0]=10001&context=template`,
    );
    await page.waitForLoadState('networkidle');
    await page.waitForTimeout(2000);
    const lldLink = await findFirstLink(page, 'a[href*="popup=lldrule.edit"]');
    if (lldLink) formUrls['discovery-rule'] = lldLink;

    const lldHref = lldLink ?? '';
    const itemidMatch = lldHref.match(/itemid=(\d+)/);
    const lldItemId = itemidMatch ? itemidMatch[1] : '';

    // Item prototype.
    if (lldItemId) {
      await page.goto(
        `${BASE_URL}/zabbix.php?action=item.prototype.list&parent_discoveryid=${lldItemId}&context=template`,
      );
      await page.waitForLoadState('networkidle');
      await page.waitForTimeout(2000);
      const itemProtoLink = await findFirstLink(page, 'a[href*="popup=item.prototype.edit"]');
      if (itemProtoLink) formUrls['item-prototype'] = itemProtoLink;
    } else {
      console.warn('No LLD rule found, skipping item-prototype');
    }

    // Trigger.
    await page.goto(`${BASE_URL}/zabbix.php?action=trigger.list&context=host`);
    await page.waitForLoadState('networkidle');
    await page.waitForTimeout(2000);
    const triggerLink = await findFirstLink(page, 'a[href*="popup=trigger.edit"]');
    if (triggerLink) formUrls['trigger'] = triggerLink;

    // Trigger prototype.
    if (lldItemId) {
      await page.goto(
        `${BASE_URL}/zabbix.php?action=trigger.prototype.list&parent_discoveryid=${lldItemId}&context=template`,
      );
      await page.waitForLoadState('networkidle');
      await page.waitForTimeout(2000);
      const triggerProtoLink = await findFirstLink(page, 'a[href*="popup=trigger.prototype.edit"]');
      if (triggerProtoLink) formUrls['trigger-prototype'] = triggerProtoLink;
    } else {
      console.warn('No LLD rule found, skipping trigger-prototype');
    }

    // Template.
    await page.goto(`${BASE_URL}/zabbix.php?action=template.list`);
    await page.waitForLoadState('networkidle');
    await page.waitForTimeout(2000);
    const templateLink = await findFirstLink(page, 'a[href*="popup=template.edit"]');
    if (templateLink) formUrls['template'] = templateLink;

    // Host prototype (from LLD rule on template).
    if (lldItemId) {
      await page.goto(
        `${BASE_URL}/zabbix.php?action=host.prototype.list&parent_discoveryid=${lldItemId}&context=template`,
      );
      await page.waitForLoadState('networkidle');
      await page.waitForTimeout(2000);
      const hostProtoLink = await findFirstLink(page, 'a[href*="popup=host.prototype.edit"]');
      if (hostProtoLink) formUrls['host-prototype'] = hostProtoLink;
    } else {
      console.warn('No LLD rule found, skipping host-prototype');
    }

    for (const spec of FORMS) {
      const url = formUrls[spec.name];
      if (!url) {
        console.warn(`No element found for: ${spec.name}`);
        continue;
      }
      console.log(`Capturing ${spec.name}...`);
      await captureForm(page, spec, url);
    }

    // Override.
    if (formUrls['item']) {
      console.log('Capturing override...');
      await captureOverride(page, formUrls['item']);
    }

    const theme = await page.evaluate(() => {
      const el = document.querySelector('html');
      return el?.getAttribute('theme') ?? 'default';
    });
    const readmePath = path.join(OUT_DIR, 'README.md');
    fs.writeFileSync(
      readmePath,
      `# UI Reference\n\nZabbix version: ${version}\nTheme: ${theme}\nGenerated: ${new Date().toISOString()}\n`,
      'utf-8',
    );
    console.log('README written');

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
