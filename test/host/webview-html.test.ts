import { describe, expect, it } from 'vitest';
import * as fake from './fake-vscode';
import { activate } from '../../src/extension/extension';

// Источники ресурсов в HTML webview должны разрешаться его CSP: иначе стили
// блокируются, и форма выглядит неоформленной.
const CSP_SOURCE = 'https://*.vscode-cdn.net';

function resolveView(): { html: string; options: Record<string, unknown> } {
  fake.webviews.length = 0;
  activate({
    subscriptions: [],
    extensionUri: fake.Uri.file(process.cwd()),
    extensionPath: process.cwd(),
  } as never);
  const view = fake.webviews[0];
  expect(view, 'webview окна свойств не создан').toBeDefined();
  return {
    html: view.webview.html,
    options: view.webview.options as Record<string, unknown>,
  };
}

describe('HTML окна свойств и CSP', () => {
  it('CSP разрешает стили и шрифты через cspSource', () => {
    const { html } = resolveView();
    const csp = /Content-Security-Policy" content="([^"]+)"/.exec(html)?.[1] ?? '';
    expect(csp).toContain(`style-src ${CSP_SOURCE}`);
    expect(csp).toContain(`font-src ${CSP_SOURCE}`);
    expect(csp).toContain(`img-src ${CSP_SOURCE}`);
  });

  it('все ссылки на стили и скрипты принадлежат разрешённому источнику', () => {
    const { html } = resolveView();
    const urls = [...html.matchAll(/(?:href|src)="([^"]+)"/g)].map((m) => m[1]);
    expect(urls.length).toBeGreaterThan(0);
    for (const url of urls) {
      expect(url, url).toMatch(/^https:\/\/[^/]+\.vscode-cdn\.net\//);
    }
  });

  it('webview может читать файлы расширения и запускает скрипты', () => {
    const { options } = resolveView();
    expect(options.enableScripts).toBe(true);
    expect(JSON.stringify(options.localResourceRoots)).toContain(process.cwd());
  });
});
