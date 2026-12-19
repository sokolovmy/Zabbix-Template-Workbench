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
          triggers:
            - uuid: 2123456789ab4def8123456789abcdef
              expression: last(/T/item.one)>0
              name: Trigger one
      discovery_rules:
        - uuid: 3123456789ab4def8123456789abcdef
          name: LLD one
          key: lld.one
          delay: 3600
          item_prototypes:
            - uuid: 4123456789ab4def8123456789abcdef
              name: Item proto
              key: item.proto[{#MACRO}]
              trigger_prototypes:
                - uuid: 5123456789ab4def8123456789abcdef
                  expression: last(/T/item.proto[{#MACRO}])>0
                  name: Trigger proto
          trigger_prototypes:
            - uuid: 6123456789ab4def8123456789abcdef
              expression: last(/T/item.one)>0
              name: LLD trigger proto
          host_prototypes:
            - uuid: 7123456789ab4def8123456789abcdef
              host: Host proto
              group_links:
                - name: Templates
          discovery_prototypes:
            - uuid: 8123456789ab4def8123456789abcdef
              name: LLD proto
              key: lld.proto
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

/**
 * Полный цикл для одного вида узла: модель → locate → state → DOM.
 * Возвращает заголовки вкладок и число полей формы.
 */
async function renderKind(
  code: string,
  nodeKind: string,
): Promise<{ tabs: string[]; fields: number }> {
  const dom = new JSDOM(
    '<!doctype html><html><head><meta name="zbx-csp-nonce" content="n"></head><body><main id="form-root"></main></body></html>',
    // pretendToBeVisual: requestAnimationFrame нужен CodeMirror-редакторам.
    { runScripts: 'outside-only', pretendToBeVisual: true },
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
  // Узлы-контейнеры секций (например, «LLD») не имеют текста – берём первый
  // узел вида, который locateObject находит.
  const candidates = [...model.nodes.values()].filter((n) => n.kind === nodeKind);
  expect(candidates.length, `в модели нет узла ${nodeKind}`).toBeGreaterThan(0);
  let node: (typeof candidates)[number] | undefined;
  let located: ReturnType<typeof locateObject>;
  for (const candidate of candidates) {
    const found = locateObject(template, candidate.id);
    if (found) {
      node = candidate;
      located = found;
      break;
    }
  }
  expect(node, `locateObject не нашёл ${nodeKind}`).toBeDefined();
  const kind = formKindForNodeKind(located!.kind)!;
  const layout = layoutForKind(kind);
  if (!layout) throw new Error(`нет раскладки для ${kind}`);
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
  return {
    tabs: [...doc.querySelectorAll('[role="tab"]')].map((t) => t.textContent?.trim() ?? ''),
    fields: doc.querySelectorAll('input, select, textarea, table').length,
  };
}

describe('webview окна свойств с настоящим API VS Code', () => {
  it('отправляет ready и рисует форму item после сообщения state', async () => {
    const code = await bundle();
    const { tabs, fields } = await renderKind(code, 'item');
    expect(tabs).toEqual(expect.arrayContaining(['Item', 'Tags', 'Preprocessing']));
    expect(fields).toBeGreaterThan(5);
  });

  // Y5: smoke-тест открывает форму каждого нового вида (карточки F1/Y5).
  const KINDS: { nodeKind: string; tabs: string[] }[] = [
    { nodeKind: 'template', tabs: ['Template', 'Tags', 'Macros', 'Value mapping'] },
    { nodeKind: 'trigger', tabs: ['Trigger', 'Tags', 'Dependencies'] },
    {
      nodeKind: 'lld',
      tabs: ['Discovery rule', 'Preprocessing', 'LLD macros', 'Filters', 'Overrides'],
    },
    { nodeKind: 'item-prototype', tabs: ['Item prototype', 'Tags', 'Preprocessing'] },
    { nodeKind: 'trigger-prototype', tabs: ['Trigger prototype', 'Tags', 'Dependencies'] },
    { nodeKind: 'host-prototype', tabs: ['Host', 'Tags', 'Macros', 'Inventory'] },
    {
      nodeKind: 'discovery-prototype',
      tabs: ['Discovery prototype', 'Preprocessing', 'LLD macros', 'Filters', 'Overrides'],
    },
  ];

  for (const { nodeKind, tabs } of KINDS) {
    it(`рисует форму ${nodeKind} с вкладками ${tabs.join(', ')}`, async () => {
      const code = await bundle();
      const rendered = await renderKind(code, nodeKind);
      expect(rendered.tabs).toEqual(expect.arrayContaining(tabs));
      expect(rendered.fields).toBeGreaterThan(0);
    });
  }
});
