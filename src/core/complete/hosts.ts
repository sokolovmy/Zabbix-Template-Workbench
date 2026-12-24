import { locateObjects, valueAtPath } from '../form/locate';

/** Техническое имя шаблона → ключи его item. */
export function templateHosts(text: string): Record<string, string[]> {
  const objects = locateObjects(text);
  const hosts: Record<string, string[]> = {};
  for (const tpl of objects.filter((o) => o.kind === 'template')) {
    const name = valueAtPath(tpl.value, 'template');
    if (typeof name !== 'string') continue;
    hosts[name] = objects
      .filter((o) => o.kind.startsWith('item') && o.editPath[2] === tpl.editPath[2])
      .map((o) => valueAtPath(o.value, 'key'))
      .filter((k): k is string => typeof k === 'string');
  }
  return hosts;
}
