/**
 * Шаблоны всех версий берутся прямо из клона Zabbix, checkout не нужен.
 * Клон – `.zabbix` в корне проекта, другой путь задаёт `ZBX=<путь>`.
 * Ветка каждой версии задана в `zabbix-versions.json` в корне проекта.
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

export interface Template {
  name: string;
  read: () => string;
}

/** Версия → ветки по убыванию приоритета: берётся первая, что есть в клоне. */
const BRANCHES: Record<string, string[]> = JSON.parse(
  fs.readFileSync(path.join(__dirname, '../../zabbix-versions.json'), 'utf8'),
);
export const VERSIONS = Object.keys(BRANCHES).sort((a, b) => Number(a) - Number(b));
const DEFAULT_REPO = path.join(__dirname, '../../.zabbix');

const git = (...args: string[]): string => {
  const repo = process.env['ZBX'] || DEFAULT_REPO;
  // Без этой проверки git -C на пустом каталоге нашёл бы репозиторий самого плагина.
  if (!fs.existsSync(path.join(repo, '.git')) && !fs.existsSync(path.join(repo, 'HEAD'))) {
    throw new Error(`Нет клона zabbix в ${repo}: склонируйте его туда или задайте ZBX=<путь>`);
  }
  return execFileSync('git', ['-C', repo, ...args], {
    encoding: 'utf8',
    maxBuffer: 64 << 20,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
};

function refOf(version: string): string {
  const candidates = BRANCHES[version]!;
  const found = candidates.find((ref) => {
    try {
      git('rev-parse', '--verify', '--quiet', `${ref}^{commit}`);
      return true;
    } catch {
      return false;
    }
  });
  if (!found) throw new Error(`Zabbix ${version}: в клоне нет веток ${candidates.join(', ')}`);
  return found;
}

/**
 * `quick.json` подобран по покрытию (`select.ts`). Быстрый прогон берёт первые
 * шаблоны каждой версии, `cover` – все из набора, `full` – все шаблоны клона.
 */
const LIMIT = process.env['COMPAT_COVER'] === '1' ? Infinity : 6;
const quick: Record<string, string[]> | null =
  process.env['COMPAT_FULL'] === '1'
    ? null
    : JSON.parse(fs.readFileSync(path.join(__dirname, 'quick.json'), 'utf8'));

export function templates(version: string): Template[] {
  const ref = refOf(version);
  // Часть шаблонов ветки экспортирована более старой версией – берём только свою.
  const own = `<version>${version}</version>|^  version: '${version}'`;
  return git('grep', '-l', '-E', own, ref, '--', 'templates')
    .split('\n')
    .map((line) => line.slice(line.indexOf(':') + 1))
    .filter((f) => /\.(xml|yaml)$/.test(f) && !f.startsWith('templates/media/'))
    .filter((f) => quick === null || quick[version]?.slice(0, LIMIT).includes(f))
    .map((name) => ({ name, read: () => git('show', `${ref}:${name}`) }));
}
