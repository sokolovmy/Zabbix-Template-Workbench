/**
 * Подбирает `quick.json`: на каждую версию – немного шаблонов, в которых вместе
 * есть всё, что встречается в официальных шаблонах. `npm run compat:select`.
 */
import fs from 'node:fs';
import path from 'node:path';
import { it } from 'vitest';
import { parseDocument } from '../../src/core/document';
import { valueFromAst } from '../../src/core/rules/ast';
import { templates, VERSIONS } from './zabbix';

/** Поля-перечисления: каждое значение – отдельная возможность. */
const ENUMS = new Set(
  (
    'type value_type authtype operator evaltype status priority discover operationobject ' +
    'error_handler post_type output_format recovery_mode correlation_mode request_method ' +
    'retrieve_mode manual_close inventory_link drawtype calc_fnc yaxisside graph_type'
  ).split(' '),
);

/** Пути полей и значения перечислений одного файла. */
function features(node: any, at: string, out: Set<string>): void {
  if (node?.kind === 'map') {
    for (const key of node.keys as string[]) {
      // XML: `item`, `item1`, `item2` – один элемент списка.
      const next = `${at}.${key.replace(/\d+$/, '')}`;
      out.add(next);
      features(node.entries.get(key), next, out);
    }
  } else if (node?.items) {
    for (const item of node.items) features(item, at, out);
  } else if (ENUMS.has(at.slice(at.lastIndexOf('.') + 1))) {
    const value = String(node?.value ?? '');
    if (/^[A-Z0-9_]+$/.test(value)) out.add(`${at}=${value}`);
  }
}

it('select', () => {
  const file = path.join(__dirname, 'quick.json');
  // Версии, которых нет в этом клоне, сохраняют прежний набор.
  const chosen: Record<string, string[]> = fs.existsSync(file)
    ? JSON.parse(fs.readFileSync(file, 'utf8'))
    : {};
  for (const version of VERSIONS) {
    let list: ReturnType<typeof templates>;
    try {
      list = templates(version);
    } catch {
      fs.writeSync(2, `${version}: нет в клоне, пропуск\n`);
      continue;
    }
    const all = list.map((t) => {
      const text = t.read();
      const found = new Set<string>();
      features(valueFromAst(parseDocument(text).document), '', found);
      return { name: t.name, size: text.length, found };
    });
    const left = new Set(all.flatMap((t) => [...t.found]));
    const total = left.size;
    const picked: typeof all = [];
    while (left.size > 0) {
      // Больше нового на единицу размера: крупные шаблоны проверяются долго.
      const score = (t: (typeof all)[number]): number =>
        [...t.found].filter((f) => left.has(f)).length / (20_000 + t.size);
      const best = all.reduce((a, b) => (score(b) > score(a) ? b : a));
      picked.push(best);
      best.found.forEach((f) => left.delete(f));
    }
    // Убрать те, что покрыты выбранными позже.
    for (const t of [...picked].sort((a, b) => b.size - a.size)) {
      const rest = picked.filter((p) => p !== t);
      if ([...t.found].every((f) => rest.some((p) => p.found.has(f)))) {
        picked.splice(picked.indexOf(t), 1);
      }
    }
    // Порядок отбора сохраняется: первые шаблоны дают больше всего.
    chosen[version] = picked.map((t) => t.name);
    const seen = new Set(picked.slice(0, 6).flatMap((t) => [...t.found]));
    fs.writeSync(2, `${version}: первые 6 – ${Math.round((100 * seen.size) / total)}%\n`);
    const kb = Math.round(picked.reduce((s, t) => s + t.size, 0) / 1024);
    fs.writeSync(
      2,
      `${version}: ${total} features, ${picked.length}/${all.length} templates, ${kb} KB\n`,
    );
  }
  fs.writeFileSync(file, JSON.stringify(chosen, null, 2) + '\n');
}, 600_000);
