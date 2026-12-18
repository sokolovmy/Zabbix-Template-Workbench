import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { buildModel, findNode, revealRange } from '../../src/core/model/model';

const SCHEMAS = join(process.cwd(), 'schemas');
const CORPUS = join(process.cwd(), 'test', 'fixtures', 'corpus');

const docker = readFileSync(join(CORPUS, '8.2', 'src', 'template_app_docker.yaml'), 'utf8');
const linux = readFileSync(join(CORPUS, '8.2', 'src', 'template_os_linux.yaml'), 'utf8');

describe('buildModel', () => {
  it('builds the root structure for a template', () => {
    const model = buildModel(docker, SCHEMAS);
    expect(model.version).toBe('8.2');
    expect(model.roots).toEqual(['templates-root']);
    const root = model.nodes.get('templates-root')!;
    expect(root.kind).toBe('templates-root');
    expect(root.label).toBe('Шаблоны');
    // Один шаблон в файле
    expect(root.children).toHaveLength(1);
    const tpl = model.nodes.get(root.children[0])!;
    expect(tpl.kind).toBe('template');
    expect(tpl.label).toBe('Docker by Zabbix agent 2');
  });

  it('has Items and LLD sections for a template with items', () => {
    const model = buildModel(linux, SCHEMAS);
    const root = model.nodes.get('templates-root')!;
    const tpl = model.nodes.get(root.children[0])!;
    const kinds = tpl.children.map((id) => model.nodes.get(id)!.kind);
    expect(kinds).toContain('items');
    expect(kinds).toContain('lld');
  });

  it('links root triggers to the template by expression', () => {
    const model = buildModel(linux, SCHEMAS);
    const root = model.nodes.get('templates-root')!;
    const tpl = model.nodes.get(root.children[0])!;
    const trigSection = tpl.children
      .map((id) => model.nodes.get(id)!)
      .find((n) => n.kind === 'triggers');
    expect(trigSection).toBeDefined();
    expect(trigSection!.children.length).toBeGreaterThan(0);
  });

  it('uses UUID as stable ID when present (5.4+)', () => {
    const model = buildModel(docker, SCHEMAS);
    const root = model.nodes.get('templates-root')!;
    const tpl = model.nodes.get(root.children[0])!;
    // UUID шаблона из файла
    expect(tpl.id).toBe('c5fd214cdd0d4b3b8272e73b022ba5c2');
  });

  it('keeps stable IDs across rebuilds (same text)', () => {
    const a = buildModel(docker, SCHEMAS);
    const b = buildModel(docker, SCHEMAS);
    const idsA = [...a.nodes.keys()].sort();
    const idsB = [...b.nodes.keys()].sort();
    expect(idsA).toEqual(idsB);
  });

  it('does not mix templates: each template has its own subtree', () => {
    const model = buildModel(linux, SCHEMAS);
    const root = model.nodes.get('templates-root')!;
    // Все потомки шаблона имеют parent-цепочку к этому шаблону
    const tpl = model.nodes.get(root.children[0])!;
    for (const childId of tpl.children) {
      const child = model.nodes.get(childId)!;
      expect(child.parent).toBe(tpl.id);
    }
  });
});

describe('findNode', () => {
  it('finds a node by name (case-insensitive substring)', () => {
    const model = buildModel(docker, SCHEMAS);
    const id = findNode(model, 'docker');
    expect(id).not.toBeNull();
    const node = model.nodes.get(id!)!;
    expect(node.label.toLowerCase()).toContain('docker');
  });

  it('returns null when no node matches', () => {
    const model = buildModel(docker, SCHEMAS);
    expect(findNode(model, 'nonexistent-xyz-123')).toBeNull();
  });
});

describe('revealRange', () => {
  it('returns a range for an object node', () => {
    const model = buildModel(docker, SCHEMAS);
    const root = model.nodes.get('templates-root')!;
    const tpl = model.nodes.get(root.children[0])!;
    const range = revealRange(model, tpl.id);
    expect(range).not.toBeNull();
    expect(range!.start).toBeGreaterThanOrEqual(0);
    expect(range!.end).toBeGreaterThan(range!.start);
  });

  it('returns the key range for a group node', () => {
    const model = buildModel(linux, SCHEMAS);
    const range = revealRange(model, 'templates-root');
    expect(range).not.toBeNull();
    expect(linux.slice(range!.start, range!.end)).toBe('templates');
  });

  it('returns null for an unknown node id', () => {
    const model = buildModel(linux, SCHEMAS);
    expect(revealRange(model, 'no-such-node')).toBeNull();
  });
});

describe('Value maps (5.0 / 5.2)', () => {
  const valueMaps50 = `zabbix_export:
  version: '5.0'
  templates:
    - template: 'My Template'
      name: 'My Template'
      items:
        - name: 'CPU'
          key: 'system.cpu'
  value_maps:
    - name: 'Status'
      mappings:
        - value: '0'
          newvalue: 'Down'
        - value: '1'
          newvalue: 'Up'
`;

  it('adds a global Value maps node for 5.0', () => {
    const model = buildModel(valueMaps50, SCHEMAS);
    expect(model.version).toBe('5.0');
    expect(model.roots).toContain('valuemaps-root');
    const vmRoot = model.nodes.get('valuemaps-root')!;
    expect(vmRoot.kind).toBe('valuemaps-root');
    expect(vmRoot.children).toHaveLength(1);
    const vm = model.nodes.get(vmRoot.children[0])!;
    expect(vm.kind).toBe('valuemap');
    expect(vm.label).toBe('Status');
  });

  it('does not add Value maps for 8.2 (they are a tab, not a tree node)', () => {
    const model = buildModel(docker, SCHEMAS);
    expect(model.roots).not.toContain('valuemaps-root');
  });
});

describe('Root triggers linking', () => {
  it('links a root trigger to a template by expression', () => {
    const text = `zabbix_export:
  version: '8.2'
  templates:
    - template: 'Linux'
      name: 'Linux'
  triggers:
    - expression: '/Linux/system.cpu.load'
      name: 'CPU load'
      priority: WARNING
`;
    const model = buildModel(text, SCHEMAS);
    const root = model.nodes.get('templates-root')!;
    const tpl = model.nodes.get(root.children[0])!;
    const trigSection = tpl.children
      .map((id) => model.nodes.get(id)!)
      .find((n) => n.kind === 'triggers');
    expect(trigSection).toBeDefined();
    expect(trigSection!.children).toHaveLength(1);
    const trig = model.nodes.get(trigSection!.children[0])!;
    expect(trig.kind).toBe('trigger');
    expect(trig.label).toBe('CPU load');
  });

  it('creates a "Без привязки" group for an unlinked root trigger', () => {
    const text = `zabbix_export:
  version: '8.2'
  templates:
    - template: 'Linux'
      name: 'Linux'
  triggers:
    - expression: '/Unknown/system.cpu.load'
      name: 'Orphan'
      priority: WARNING
`;
    const model = buildModel(text, SCHEMAS);
    const root = model.nodes.get('templates-root')!;
    const unlinked = root.children
      .map((id) => model.nodes.get(id)!)
      .find((n) => n.kind === 'triggers' && n.unlinked);
    expect(unlinked).toBeDefined();
    expect(unlinked!.label).toBe('Без привязки');
  });
});
