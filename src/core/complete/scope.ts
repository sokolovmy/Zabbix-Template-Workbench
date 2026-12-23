/** LLD-макросы, доступные объекту: своё правило обнаружения и цепочка его master item. */
import { locateObjects, nodeAtOffset, valueAtPath, type LocatedObject } from '../form/locate';
import { lldMacros } from './suggest';

/** Путь правила, внутри которого лежит объект (`null` – объект вне LLD). */
function rulePath(o: LocatedObject): string | null {
  const at = Math.max(
    o.editPath.lastIndexOf('discovery_rules'),
    o.editPath.lastIndexOf('discovery_prototypes'),
  );
  return at < 0 ? null : JSON.stringify(o.editPath.slice(0, at + 2));
}

export function scopedMacros(text: string, nodeId: string): string[] {
  const objects = locateObjects(text);
  const self = objects.find((o) => o.nodeId === nodeId);
  if (!self) return [];
  const byPath = new Map(objects.map((o) => [JSON.stringify(o.editPath), o]));
  const sameTemplate = (o: LocatedObject): boolean =>
    o.editPath[1] === self.editPath[1] && o.editPath[2] === self.editPath[2];
  const byKey = new Map<unknown, LocatedObject>();
  for (const o of objects) {
    if (sameTemplate(o) && o.kind.startsWith('item')) byKey.set(valueAtPath(o.value, 'key'), o);
  }
  const chain = (start: LocatedObject): LocatedObject[] => {
    const out: LocatedObject[] = [];
    let next: LocatedObject | undefined = start;
    while (next && !out.includes(next)) {
      out.push(next);
      next = byKey.get(valueAtPath(next.value, 'master_item.key'));
    }
    return out;
  };
  const path = rulePath(self);
  const rule = path === null ? undefined : byPath.get(path);
  // Вне LLD макросы нужны только источнику данных правила (его master item).
  const sources = rule
    ? [self, ...chain(rule)]
    : objects.filter((o) => {
        const own = rulePath(o);
        return own === JSON.stringify(o.editPath) && sameTemplate(o) && chain(o).includes(self);
      });
  return lldMacros(JSON.stringify([self, ...sources].map((o) => o.value)));
}

export function macrosAt(text: string, offset: number): string[] {
  const nodeId = nodeAtOffset(text, offset);
  return nodeId === null ? [] : scopedMacros(text, nodeId);
}
