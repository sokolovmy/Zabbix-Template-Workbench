/**
 * Шаблоны всех версий берутся прямо из клона Zabbix, checkout не нужен.
 * Клон – `.zabbix` в корне проекта, другой путь задаёт `ZBX=<путь>`.
 * Версия X.Y – ветка `origin/release/X.Y`; у 8.2 ветки ещё нет, её коммит – в `zabbix.lock`.
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

export interface Template {
  name: string;
  read: () => string;
}

export const VERSIONS = [
  '5.0', '5.2', '5.4', '6.0', '6.2', '6.4', '7.0', '7.2', '7.4', '8.0', '8.2',
];
const LOCK = path.join(__dirname, '../../zabbix.lock');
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

const refOf = (version: string): string =>
  version === '8.2' ? fs.readFileSync(LOCK, 'utf8').trim() : `origin/release/${version}`;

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
