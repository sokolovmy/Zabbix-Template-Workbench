import type { ValueNode } from '../../contracts/diagnostics';
import { xmlItemName } from '../form/locate';

/** XML: повторные теги (`tag`, `tag1`, …) – это список, как в YAML и JSON. */
export function xmlLists(node: ValueNode, key = ''): ValueNode {
  if (node.kind === 'list') return { ...node, items: node.items.map((i) => xmlLists(i)) };
  if (node.kind !== 'map') return node;
  const item = xmlItemName(key);
  const isList =
    item !== key && node.keys.length > 0 && node.keys.every((k) => k.replace(/\d+$/, '') === item);
  if (isList) {
    return {
      kind: 'list',
      range: node.range,
      items: node.keys.map((k) => xmlLists(node.entries.get(k)!)),
      keyRange: null,
    };
  }
  return {
    ...node,
    entries: new Map(node.keys.map((k) => [k, xmlLists(node.entries.get(k)!, k)])),
  };
}
