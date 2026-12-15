/**
 * Генерация выходов каскадных удалений для проверки эталоном (F4).
 * Запуск: node dist/delete-oracle.js <outDir>
 */
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { planDeletion } from '../src/core/delete';
import { applyEdits } from '../src/core/edit';
import { buildModel } from '../src/core/model/model';
import { detectVersion } from '../src/core/versions';

const SCHEMAS = join(process.cwd(), 'schemas');
const CORPUS = join(process.cwd(), 'test', 'fixtures', 'corpus');
const outDir = process.argv[2] ?? join(process.cwd(), 'tmp-delete-oracle');
mkdirSync(outDir, { recursive: true });

interface Case {
  file: string;
  version: string;
  /** kind узла модели для цели; null – первый объект подходящего вида. */
  kind: string;
  tag: string;
}

const cases: Case[] = [
  { file: '8.2/src/template_os_linux.yaml', version: '8.2', kind: 'item', tag: 'item' },
  { file: '8.2/src/template_os_linux.yaml', version: '8.2', kind: 'lld', tag: 'lld' },
  { file: '8.2/src/template_os_linux.yaml', version: '8.2', kind: 'trigger', tag: 'trigger' },
  { file: '8.2/src/template_os_linux.yaml', version: '8.2', kind: 'template', tag: 'template' },
  { file: '7.0/src/template_app_docker.yaml', version: '7.0', kind: 'item', tag: 'docker-item' },
  { file: '7.0/src/template_app_docker.yaml', version: '7.0', kind: 'lld', tag: 'docker-lld' },
  { file: '6.0/src/template_os_linux.yaml', version: '6.0', kind: 'item', tag: 'linux6-item' },
  { file: '6.0/src/template_module_linux.yaml', version: '6.0', kind: 'item', tag: 'module6-item' },
];

let n = 0;
for (const c of cases) {
  const yaml = readFileSync(join(CORPUS, c.file), 'utf8');
  const model = buildModel(yaml, SCHEMAS);
  // узлы-секции (range null) – не объекты; берём реальные объекты
  const node = [...model.nodes.values()].find((x) => x.kind === c.kind && x.range !== null);
  if (node === undefined) {
    console.log(`SKIP ${c.tag}: no ${c.kind} node`);
    continue;
  }
  const plan = planDeletion(yaml, c.version, { nodeId: node.id });
  if (plan.notFound) {
    console.log(`SKIP ${c.tag}: notFound`);
    continue;
  }
  const result = applyEdits(yaml, plan.ops, { version: c.version, schemasDir: SCHEMAS });
  if (result.skipped.length > 0) {
    console.log(`SKIP ${c.tag}: skipped ${JSON.stringify(result.skipped)}`);
    continue;
  }
  const name = `${c.tag}.yaml`;
  writeFileSync(join(outDir, name), result.text);
  console.log(
    `OK ${name}: deletions=${plan.deletions.length} mods=${plan.modifications.length} formulas=${plan.formulas.length}`,
  );
  n++;
}
console.log(`generated ${n}`);
