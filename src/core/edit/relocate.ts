/**
 * Место триггера по правилам экспорта Zabbix: ссылается на один item – внутри него,
 * иначе – в общем списке (`zabbix_export.triggers` / `trigger_prototypes` правила).
 * Блок переносится построчно: комментарии и форматирование сохраняются.
 */
import { locateObjects, valueAtPath, type LocatedObject } from '../form/locate';

const KEY = String.raw`[\w.\-]+(?:\[(?:"(?:\\.|[^"\\])*"|\[[^\]]*\]|[^\]"[])*\])?`;
const MODERN = new RegExp(String.raw`\(\s*\/([^\/(){}]*)\/(${KEY})`, 'g');
const LEGACY = new RegExp(String.raw`\{([^{}:$#]+):(${KEY})\.\w+\([^()]*\)\}`, 'g');

const refs = (o: LocatedObject): [string, string][] => {
  const text = ['expression', 'recovery_expression']
    .map((f) => String(valueAtPath(o.value, f) ?? ''))
    .join(' ');
  return [...text.matchAll(MODERN), ...text.matchAll(LEGACY)].map((m) => [m[1]!, m[2]!]);
};

const indentOf = (line: string): number => /^\s*/.exec(line)![0].length;

/** Номера первой и последней строки объекта. */
function span(text: string, o: LocatedObject): [number, number] {
  const line = (offset: number): number => text.slice(0, offset).split('\n').length - 1;
  // Диапазон XML начинается с переноса строки после открывающего тега.
  let first = line(o.range.start + /^\s*/.exec(text.slice(o.range.start))![0].length);
  let last = line(text.slice(0, o.range.end).trimEnd().length);
  // XML и JSON: диапазон – содержимое объекта, блок берётся вместе с его тегом/скобками.
  const lines = text.split('\n');
  const open = /^\s*(\{|<(trigger|trigger_prototype|item|item_prototype|discovery_rule)>)\s*$/;
  if (/^\s*[{<]/.test(text) && !open.test(lines[first]!)) {
    const indent = indentOf(lines[first]!);
    while (first > 0 && indentOf(lines[first]!) >= indent) first--;
    while (last < lines.length - 1 && indentOf(lines[last]!) >= indent) last++;
  }
  return [first, last];
}

const within = (inner: LocatedObject, outer: LocatedObject): boolean =>
  inner.range.start >= outer.range.start && inner.range.end <= outer.range.end;

export function relocateTrigger(text: string, nodeId: string): string {
  const objects = locateObjects(text);
  const self = objects.find((o) => o.nodeId === nodeId);
  if (!self || !/^trigger(-prototype)?$/.test(self.kind)) return text;
  const proto = self.kind === 'trigger-prototype';
  const json = text.trimStart().startsWith('{');
  const xml = text.trimStart().startsWith('<');
  const list = proto ? 'trigger_prototypes' : 'triggers';
  const itemKind = proto ? 'item-prototype' : 'item';

  const found = new Map(refs(self).map((r) => [r.join('\n'), r]));
  if (found.size === 0) return text;
  const rule = proto ? objects.filter((o) => o.kind === 'lld' && within(self, o)).pop() : undefined;
  if (proto && !rule) return text;
  let target: LocatedObject | undefined;
  if (found.size === 1) {
    const [host, key] = [...found.values()][0]!;
    target = objects.find(
      (o) =>
        o.kind === itemKind &&
        valueAtPath(o.value, 'key') === key &&
        (!rule || within(o, rule)) &&
        objects.some(
          (t) => t.kind === 'template' && within(o, t) && valueAtPath(t.value, 'template') === host,
        ),
    );
  }
  const owner = objects.find((o) => o.kind === itemKind && within(self, o));
  const atTop = !owner && (proto || !objects.some((o) => o.kind === 'template' && within(self, o)));
  if (target ? owner?.nodeId === target.nodeId : atTop) return text;

  const lines = text.split('\n');
  const [from, to] = span(text, self);
  const block = lines.slice(from, to + 1);
  if (json) block[block.length - 1] = block[block.length - 1]!.replace(/,\s*$/, '');
  const sibling = objects
    .filter((o) => o !== self && o.kind === self.kind)
    .filter((o) => {
      const inItem = objects.find((i) => i.kind === itemKind && within(o, i));
      if (target) return inItem?.nodeId === target.nodeId;
      if (inItem) return false;
      return rule ? within(o, rule) : !objects.some((t) => t.kind === 'template' && within(o, t));
    })
    .pop();

  // Куда вставить (номер строки исходного текста) и что.
  const step = xml || json ? 4 : 2;
  const shift = (indent: number): string[] => {
    const delta = indent - indentOf(block[0]!);
    return block.map((l) =>
      l.trim() === '' ? l : ' '.repeat(Math.max(0, indentOf(l) + delta)) + l.trimStart(),
    );
  };
  let at: number;
  let added: string[];
  let comma = -1;
  if (sibling) {
    at = span(text, sibling)[1] + 1;
    added = shift(indentOf(lines[span(text, sibling)[0]]!));
    if (json) comma = at - 1;
  } else {
    const parent = target ?? rule;
    let indent: number;
    if (parent) {
      const [first, last] = span(text, parent);
      indent =
        xml || json ? indentOf(lines[first]!) + step : /^\s*(- )?/.exec(lines[first]!)![0].length;
      at = xml || json ? last : last + 1;
    } else {
      // Конец `zabbix_export`.
      const closing = lines
        .map((l, i) => [l, i] as const)
        .filter(([l]) => (xml ? l.includes('</zabbix_export>') : l.trim() === '}'));
      at = xml
        ? closing[0]![1]
        : json
          ? closing[closing.length - 2]![1]
          : text.trimEnd().split('\n').length;
      indent = json ? 8 : xml ? 4 : 2;
    }
    if (xml) added = [`<${list}>`, ...shift(indent + step), `</${list}>`];
    else if (json) added = [`"${list}": [`, ...shift(indent + step), ']'];
    else added = [`${list}:`, ...shift(indent + step)];
    added = added.map((l, i) =>
      i === 0 || (i === added.length - 1 && (xml || json)) ? ' '.repeat(indent) + l.trimStart() : l,
    );
    if (json) comma = at - 1;
  }

  // Удаляемые строки: блок и опустевший контейнер.
  let [a, b] = [from, to];
  const prev = lines[a - 1]?.trim() ?? '';
  const next = lines[b + 1] ?? '';
  const empty = xml
    ? prev === `<${list}>` && next.trim() === `</${list}>`
    : json
      ? prev === `"${list}": [` && /^\s*\],?\s*$/.test(next)
      : prev === `${list}:` &&
        !(indentOf(next) >= indentOf(lines[a]!) && next.trim().startsWith('- '));
  if (empty) [a, b] = [a - 1, xml || json ? b + 1 : b];

  const out: string[] = [];
  for (let i = 0; i <= lines.length; i++) {
    if (i === at) out.push(...added);
    if (i === lines.length || (i >= a && i <= b)) continue;
    let line = lines[i]!;
    if (i === comma) line = line.replace(/\s*$/, ',');
    out.push(line);
  }
  const result = out.join('\n');
  // Запятая перед закрывающей скобкой после удаления последнего элемента.
  return json ? result.replace(/,(\s*\n\s*[\]}])/g, '$1') : result;
}
