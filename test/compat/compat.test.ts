/**
 * Совместимость плагина с Zabbix 5.0+: всё, что делает пользователь, на
 * официальных шаблонах каждой версии. Падение называет шаблон и причину.
 */
import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import { inShard } from '../shard';
import { check } from './check';
import { templates, VERSIONS } from './zabbix';

describe.each(VERSIONS)('Zabbix %s', (version) => {
  // Нет ветки одной версии – падает только она, остальные проверяются.
  let all: ReturnType<typeof templates> = [];
  let missing: unknown = null;
  try {
    all = templates(version);
  } catch (error) {
    missing = error;
  }

  it('шаблоны найдены', () => {
    if (missing !== null) throw missing;
    expect(all.length).toBeGreaterThan(0);
  });

  const offset = VERSIONS.indexOf(version);
  const mine = all.filter((_, i) => inShard(i + offset));
  let done = 0;
  it.each(mine)('$name', ({ name, read }) => {
    // Прогресс мимо перехвата vitest: видно сразу, и ясно, на каком шаблоне сейчас работа.
    fs.writeSync(2, `[${version} ${++done}/${mine.length}] ${name}\n`);
    const format = name.endsWith('.xml') ? 'xml' : 'yaml';
    expect([...new Set(check(read(), version, format))].slice(0, 15)).toEqual([]);
  });
});
