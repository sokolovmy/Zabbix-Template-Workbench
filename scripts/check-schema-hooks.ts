/**
 * Карточки V2/V3: «неизвестный идентификатор роняет сборку» – для всех
 * версий 5.0–8.2. Бандлится и запускается из `scripts/build.js`; код 1 – сборка падает.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { SUPPORTED_VERSIONS } from '../src/core/versions';
import { schemaHookIds } from '../src/core/schema/hooks';

function fnIdsIn(value: unknown, out: Set<string>): void {
  if (value === null || typeof value !== 'object') return;
  if (Array.isArray(value)) {
    for (const item of value) fnIdsIn(item, out);
    return;
  }
  const record = value as Record<string, unknown>;
  if (typeof record.$fn === 'string') out.add(record.$fn);
  for (const key of Object.keys(record)) {
    if (key !== '$fn') fnIdsIn(record[key], out);
  }
}

export function checkSchemaHooks(root: string): void {
  const unique = new Set<string>();
  const problems: string[] = [];
  for (const version of SUPPORTED_VERSIONS) {
    const raw = readFileSync(join(root, 'schemas', `${version}.json`), 'utf8');
    const ids = new Set<string>();
    fnIdsIn(JSON.parse(raw), ids);
    const known = schemaHookIds(version);
    for (const id of [...ids].sort()) {
      unique.add(id);
      if (!known.has(id)) problems.push(`${version}: неизвестный идентификатор хука "${id}"`);
    }
  }
  if (problems.length) {
    for (const problem of problems) console.error(problem);
    process.exitCode = 1;
    return;
  }
  console.log(
    `check-schema-hooks: OK, уникальных идентификаторов в схемах 5.0–8.2: ${unique.size}`,
  );
}

if (require.main === module) {
  checkSchemaHooks(process.cwd());
}
