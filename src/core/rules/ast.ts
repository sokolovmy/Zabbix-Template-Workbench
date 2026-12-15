import type {
  AstDocumentNode,
  AstMappingNode,
  AstNode,
  AstSequenceNode,
} from '../../../docs/contracts/ast';
import type { ValueMapNode, ValueNode } from '../../../docs/contracts/diagnostics';

/**
 * AST (контракт P1) -> ValueNode (контракт V1) для движка правил.
 *
 * Ключи mapping становятся строками (в PHP int-ключи, сравнение идёт через
 * строковое представление); sequence -> `list` (ключи 0…n-1 валидны в
 * strict для yaml/json по построению). Двойные ключи: значение последнего,
 * позиция – первого, как в PHP-ассоциативном массиве.
 */
export function valueFromAst(document: AstDocumentNode): ValueNode {
  return convert(document.root);
}

function convert(node: AstNode): ValueNode {
  switch (node.kind) {
    case 'document':
      return convert(node.root);
    case 'scalar':
      return {
        kind: 'scalar',
        value: node.value,
        range: node.implicit ? null : node.range,
        valueRange: node.implicit ? null : node.valueRange,
      };
    case 'entry':
      return convert(node.value);
    case 'mapping':
      return mapping(node);
    case 'sequence':
      return sequence(node);
  }
}

function mapping(node: AstMappingNode): ValueMapNode {
  const entries = new Map<string, ValueNode>();
  const keys: string[] = [];
  for (const entry of node.entries) {
    const key = String(entry.key.value);
    if (!entries.has(key)) keys.push(key);
    entries.set(key, convert(entry.value));
  }
  return { kind: 'map', range: node.range, entries, keys };
}

function sequence(node: AstSequenceNode): ValueNode {
  return { kind: 'list', range: node.range, items: node.items.map(convert) };
}
