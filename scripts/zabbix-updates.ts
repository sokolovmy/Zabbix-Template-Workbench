/**
 * Еженедельная проверка новых функций в Zabbix.
 *
 * Источники:
 *   - `git ls-remote zabbix/zabbix` – новые ветки (новые версии) и теги;
 *   - GitHub compare API – коммиты master после zabbix.lock и файлы,
 *     затрагивающие код схем (ui/include/classes/import/).
 *
 * Отчёт – stdout и $GITHUB_STEP_SUMMARY (если задан). `--issue` создаёт или
 * обновляет GitHub-задачу с меткой `zabbix-updates` (нужен GITHUB_TOKEN,
 * permissions: issues: write). Задача одна: тело заменяется, дубли не плодятся.
 *
 * Запуск: npx tsx scripts/zabbix-updates.ts [--issue]
 */

import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const REPO = 'zabbix/zabbix';
const ROOT = path.resolve(__dirname, '..');
const LABEL = 'zabbix-updates';
// Ветки, которые считаются известными: master (trunk) и release/<версия>
// для каждой поддерживаемой версии (см. schemas/ и src/core/versions.ts).
const KNOWN_BRANCHES = new Set(['master']);
const BOT_BRANCH = /^(dependabot|copilot|renovate)\//;
// Каталог кода схем импорта: getSchema(), валидаторы, конвертеры, readers.
const SCHEMA_PREFIX = 'ui/include/classes/import/';

interface Ref {
  sha: string;
  ref: string;
}
interface Compare {
  error?: string;
  behindBy: number;
  files: string[];
  commits: { sha: string; message: string }[];
}
interface Report {
  lock: string;
  versions: string[];
  newBranches: Ref[];
  newTags: { version: string; tag: string }[];
  compare: Compare;
  findings: string[];
}

function readLock(): string {
  const lock = fs.readFileSync(path.join(ROOT, 'zabbix.lock'), 'utf8').trim();
  if (!/^[0-9a-f]{40}$/.test(lock)) throw new Error(`zabbix.lock: unexpected SHA: ${lock}`);
  return lock;
}

function knownVersions(): string[] {
  return fs
    .readdirSync(path.join(ROOT, 'schemas'))
    .filter((f) => /^\d+\.\d+\.json$/.test(f))
    .map((f) => f.replace(/\.json$/, ''))
    .sort();
}

function lsRemote(kind: string): Ref[] {
  const out = execFileSync('git', ['ls-remote', kind, `https://github.com/${REPO}.git`], {
    encoding: 'utf8',
    maxBuffer: 16 * 1024 * 1024,
  });
  const refs: Ref[] = [];
  for (const line of out.split('\n')) {
    const m = line.match(/^([0-9a-f]{40})\trefs\/(?:heads|tags)\/(.+?)(\^\{\})?$/);
    if (m && !m[3]) refs.push({ sha: m[1]!, ref: m[2]! });
  }
  return refs;
}

function firstLine(s: unknown): string {
  return String(s).split('\n')[0]!.slice(0, 100);
}

const failed = (error: string): Compare => ({ error, behindBy: 0, files: [], commits: [] });

async function compareMaster(lock: string): Promise<Compare> {
  const url = `https://api.github.com/repos/${REPO}/compare/${lock}...master`;
  const headers: Record<string, string> = {
    'Accept': 'application/vnd.github+json',
    'User-Agent': 'zabbix-template-workbench-check',
  };
  if (process.env['GITHUB_TOKEN']) {
    headers['Authorization'] = `Bearer ${process.env['GITHUB_TOKEN']}`;
  }
  const res = await fetch(url, { headers });
  if (!res.ok) return failed(`compare API: HTTP ${res.status}`);
  const data = (await res.json()) as {
    behind_by?: number;
    files?: { filename: string }[];
    commits?: { sha: string; commit?: { message?: string } }[];
  };
  return {
    behindBy: data.behind_by ?? 0,
    files: (data.files ?? []).map((f) => f.filename),
    commits: (data.commits ?? []).slice(0, 10).map((c) => ({
      sha: String(c.sha).slice(0, 8),
      message: firstLine(c.commit && c.commit.message),
    })),
  };
}

function buildReport(ctx: Report): string {
  const { lock, versions, newBranches, newTags, compare } = ctx;
  const date = new Date().toISOString().slice(0, 10);
  const lines = [`# Zabbix upstream – ${date}`, '', `zabbix.lock: \`${lock}\` (master)`, ''];

  lines.push('## Новые ветки');
  if (newBranches.length === 0) {
    lines.push('- нет');
  } else {
    for (const b of newBranches) lines.push(`- \`${b.ref}\` (${b.sha.slice(0, 8)})`);
  }
  lines.push('');

  lines.push('## Новые теги (версии вне поддерживаемых)');
  if (newTags.length === 0) {
    lines.push('- нет');
  } else {
    for (const t of newTags) lines.push(`- \`${t.tag}\` → версия ${t.version}`);
  }
  lines.push('');

  lines.push('## master после zabbix.lock');
  const schemaFiles = compare.error ? [] : compare.files.filter((f) => f.startsWith(SCHEMA_PREFIX));
  if (compare.error) {
    lines.push(`- сравнение недоступно: ${compare.error}`);
  } else if (compare.behindBy === 0) {
    lines.push('- master совпадает с zabbix.lock');
  } else {
    lines.push(`- коммитов впереди: ${compare.behindBy}`);
    for (const c of compare.commits) lines.push(`  - \`${c.sha}\` ${c.message}`);
    lines.push(
      `- файлов кода схем (${SCHEMA_PREFIX}*) изменено: ${schemaFiles.length}` +
        (compare.files.length > schemaFiles.length
          ? ` (всего файлов: ${compare.files.length})`
          : ''),
    );
    for (const f of schemaFiles.slice(0, 30)) lines.push(`  - \`${f}\``);
  }
  lines.push('');

  const findings: string[] = [];
  if (newBranches.length > 0) findings.push(`${newBranches.length} новых веток`);
  if (newTags.length > 0) findings.push(`${newTags.length} новых тегов`);
  if (!compare.error && schemaFiles.length > 0)
    findings.push(`${schemaFiles.length} файлов кода схем`);
  ctx.findings = findings;

  if (findings.length > 0) {
    lines.push('## Что делать');
    lines.push('- новая ветка/тег – новая версия Zabbix: извлечь схему (`npm run schemas`');
    lines.push('  с обновлённого `zabbix.lock`), добавить версию в `src/core/versions.ts`');
    lines.push('  и схемы, прогнать корпус и ораклы.');
    if (!compare.error && schemaFiles.length > 0) {
      lines.push('- изменён код схем – перевыпустить `npm run schemas` и ораклы');
      lines.push('  (`npm run fixtures && npm run oracle`), обновить `zabbix.lock`.');
    }
  } else {
    lines.push('Новых функций не найдено.');
  }
  return lines.join('\n');
}

async function api(method: string, url: string, body?: unknown) {
  const res = await fetch(url, {
    method,
    headers: {
      'Accept': 'application/vnd.github+json',
      'User-Agent': 'zabbix-template-workbench-check',
      'Content-Type': 'application/json',
      ...(process.env['GITHUB_TOKEN']
        ? { Authorization: `Bearer ${process.env['GITHUB_TOKEN']}` }
        : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  return { ok: res.ok, status: res.status, data };
}

async function upsertIssue(report: string, findings: string[]): Promise<void> {
  if (!process.env['GITHUB_TOKEN']) {
    console.error('--issue: GITHUB_TOKEN не задан – задача не создана.');
    return;
  }
  // Задача создаётся в репозитории плагина (в Actions), а не в upstream.
  const own = process.env['GITHUB_REPOSITORY'];
  if (!own) {
    console.error('--issue: GITHUB_REPOSITORY не задан – задача не создана.');
    return;
  }
  const base = `https://api.github.com/repos/${own}`;
  // Метка (422 – уже существует, это не ошибка).
  const labelRes = await api('POST', `${base}/labels`, {
    name: LABEL,
    color: '0e8a16',
    description: 'Еженедельная проверка upstream Zabbix',
  });
  if (!labelRes.ok && labelRes.status !== 422) {
    console.error(`label ${LABEL}: HTTP ${labelRes.status}`);
  }
  const search = await api(
    'GET',
    `${base}/issues?state=open&labels=${encodeURIComponent(LABEL)}&per_page=1`,
  );
  if (!search.ok) {
    console.error(`search issues: HTTP ${search.status}`);
    return;
  }
  const title = `Zabbix upstream: ${findings.join(', ')}`;
  const existing = (search.data as { number: number; html_url: string }[])[0];
  if (existing) {
    const res = await api('PATCH', `${base}/issues/${existing.number}`, {
      title,
      body: report,
    });
    console.log(
      res.ok ? `Задача обновлена: ${existing.html_url}` : `update issue: HTTP ${res.status}`,
    );
  } else {
    const res = await api('POST', `${base}/issues`, { title, body: report, labels: [LABEL] });
    console.log(
      res.ok
        ? `Задача создана: ${(res.data as { html_url: string }).html_url}`
        : `create issue: HTTP ${res.status}`,
    );
  }
}

async function main(): Promise<void> {
  const lock = readLock();
  const versions = knownVersions();
  for (const v of versions) KNOWN_BRANCHES.add(`release/${v}`);

  const heads = lsRemote('--heads');
  const tags = lsRemote('--tags');
  const newBranches = heads.filter((r) => !KNOWN_BRANCHES.has(r.ref) && !BOT_BRANCH.test(r.ref));
  const newTags: Report['newTags'] = [];
  const seen = new Set<string>();
  for (const t of tags) {
    const m = t.ref.match(/^(\d+\.\d+)\.\d+/);
    if (m && !versions.includes(m[1]) && !seen.has(m[1])) {
      seen.add(m[1]!);
      newTags.push({ version: m[1]!, tag: t.ref });
    }
  }

  let compare: Compare;
  try {
    compare = await compareMaster(lock);
  } catch (e) {
    compare = failed(`compare API: ${e instanceof Error ? e.message : String(e)}`);
  }

  const ctx: Report = { lock, versions, newBranches, newTags, compare, findings: [] };
  const report = buildReport(ctx);
  process.stdout.write(report + '\n');
  if (process.env['GITHUB_STEP_SUMMARY']) {
    fs.appendFileSync(process.env['GITHUB_STEP_SUMMARY'], report + '\n');
  }
  // Задача создаётся только при находках: еженедельное «без изменений» – шум.
  if (process.argv.includes('--issue') && ctx.findings.length > 0) {
    await upsertIssue(report, ctx.findings);
  }
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : String(e));
  process.exit(1);
});
