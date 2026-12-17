import type {
  AstDocumentNode,
  AstMappingNode,
  AstNode,
  AstRange,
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

/** `keyRange` – диапазон ключа записи, из которой получен узел (X1). */
function convert(node: AstNode, keyRange?: AstRange | null): ValueNode {
  switch (node.kind) {
    case 'document':
      return convert(node.root);
    case 'scalar':
      return {
        kind: 'scalar',
        value: node.value,
        range: node.implicit ? null : node.range,
        valueRange: node.implicit ? null : node.valueRange,
        keyRange: keyRange ?? null,
      };
    case 'entry':
      return convert(node.value, node.keyRange);
    case 'mapping':
      return mapping(node, keyRange);
    case 'sequence':
      return sequence(node, keyRange);
  }
}

function mapping(node: AstMappingNode, keyRange?: AstRange | null): ValueMapNode {
  const entries = new Map<string, ValueNode>();
  const keys: string[] = [];
  const keyRanges = new Map<string, AstRange>();
  for (const entry of node.entries) {
    const key = String(entry.key.value);
    if (!entries.has(key)) {
      keys.push(key);
      if (entry.keyRange) keyRanges.set(key, entry.keyRange);
    }
    entries.set(key, convert(entry.value, entry.keyRange));
  }
  return { kind: 'map', range: node.range, entries, keys, keyRanges };
}

function sequence(node: AstSequenceNode, keyRange?: AstRange | null): ValueNode {
  return {
    kind: 'list',
    range: node.range,
    items: node.items.map((item) => convert(item)),
    keyRange: keyRange ?? null,
  };
}
