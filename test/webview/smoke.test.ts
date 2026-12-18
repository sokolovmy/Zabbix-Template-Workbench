// @vitest-environment node
import { describe, expect, it } from 'vitest';
import path from 'node:path';
import { build } from 'esbuild';
import { JSDOM } from 'jsdom';
import { buildModel } from '../../src/core/model/model';
import { buildValues, locateObject } from '../../src/core/form/locate';
import { formKindForNodeKind, layoutForKind } from '../../src/core/form/layouts';

const root = path.resolve(__dirname, '../..');

const template = `zabbix_export:
  version: '8.2'
  template_groups:
    - uuid: 7df96b18c230490a9a0a9e2307226338
      name: Templates
  templates:
    - uuid: 0123456789ab4def8123456789abcdef
      template: T
      name: T
      groups:
        - name: Templates
      items:
        - uuid: 1123456789ab4def8123456789abcdef
          name: Item one
          key: item.one
`;

async function bundle(): Promise<string> {
  const result = await build({
    entryPoints: [path.join(root, 'src/webview/form/webview.ts')],
    bundle: true,
    platform: 'browser',
    format: 'iife',
    target: 'es2022',
    write: false,
    logLevel: 'silent',
  });
  return result.outputFiles[0].text;
}

describe('webview окна свойств с настоящим API VS Code', () => {
  it('отправляет ready и рисует форму item после сообщения state', async () => {
    const code = await bundle();
    const dom = new JSDOM(
      '<!doctype html><html><head><meta name="zbx-csp-nonce" content="n"></head><body><main id="form-root"></main></body></html>',
      { runScripts: 'outside-only' },
    );
    const posted: unknown[] = [];
    // Настоящий acquireVsCodeApi() возвращает только эти три метода.
    (dom.window as unknown as Record<string, unknown>).acquireVsCodeApi = () => ({
      postMessage: (m: unknown) => posted.push(m),
      getState: () => undefined,
      setState: () => undefined,
    });
    dom.window.eval(code);
    expect(posted).toContainEqual({ type: 'ready' });

    const model = buildModel(template, path.join(root, 'schemas'), 'yaml');
    const node = [...model.nodes.values()].find((n) => n.kind === 'item');
    expect(node, 'в модели нет узла item').toBeDefined();
    const located = locateObject(template, node!.id);
    const kind = formKindForNodeKind(located!.kind)!;
    const layout = layoutForKind(kind)!;
    dom.window.dispatchEvent(
      new dom.window.MessageEvent('message', {
        data: {
          type: 'state',
          kind,
          layout,
          values: buildValues(layout, located!.value),
          version: '8.2',
          nodeId: node!.id,
        },
      }),
    );

    const doc = dom.window.document;
    const tabs = [...doc.querySelectorAll('[role="tab"]')].map((t) => t.textContent?.trim());
    expect(tabs).toEqual(expect.arrayContaining(['Item', 'Tags', 'Preprocessing']));
    expect(doc.querySelectorAll('input, select, textarea').length).toBeGreaterThan(5);
  });
});
