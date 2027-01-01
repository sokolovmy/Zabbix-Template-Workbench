/**
 * Запускает команду над клоном Zabbix, стоящим на коммите из `zabbix.lock`:
 * если HEAD другой – переключает его сам (при необходимости докачав коммит).
 *
 *   tsx scripts/with-zabbix.ts php scripts/php/dump.php
 *
 * Клон – `.zabbix` или `ZBX=<путь>`.
 */
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(__dirname, '..');
const repo = path.resolve(process.env['ZBX'] || path.join(root, '.zabbix'));
const lock = fs.readFileSync(path.join(root, 'zabbix.lock'), 'utf8').trim();

function fail(message: string): never {
  console.error(message);
  process.exit(1);
}

const git = (...args: string[]): string =>
  execFileSync('git', ['-C', repo, ...args], { encoding: 'utf8' }).trim();

const succeeds = (...args: string[]): boolean =>
  spawnSync('git', ['-C', repo, ...args], { stdio: 'ignore' }).status === 0;

/** Клон без checkout (`--no-checkout`): HEAD есть, а файлов ещё нет. */
const empty = (): boolean => !fs.existsSync(path.join(repo, 'ui'));

if (!fs.existsSync(path.join(repo, '.git'))) {
  fail(
    `Нет клона zabbix в ${repo}. Склонируйте:\n` +
      '  git clone --no-checkout https://git.zabbix.com/scm/zbx/zabbix.git .zabbix',
  );
}
if (git('rev-parse', 'HEAD') !== lock || empty()) {
  // Изменения в отслеживаемых файлах чужие: молча их не теряем.
  if (
    !empty() &&
    git('status', '--porcelain', '--untracked-files=no', '--', '.', ':(exclude)ui/vendor') !== ''
  ) {
    fail(`В ${repo} есть несохранённые изменения – переключение на ${lock} отменено`);
  }
  if (!succeeds('cat-file', '-e', `${lock}^{commit}`)) {
    console.log(`Коммита ${lock} нет в клоне – загружаю`);
    execFileSync('git', ['-C', repo, 'fetch', 'origin', lock], { stdio: 'inherit' });
  }
  console.log(`Переключаю ${repo} на ${lock} (zabbix.lock)`);
  execFileSync('git', ['-C', repo, 'checkout', '--force', '--detach', lock], { stdio: 'inherit' });
}
if (!fs.existsSync(path.join(repo, 'ui', 'vendor', 'autoload.php'))) {
  fail(`Нет зависимостей PHP: composer install --working-dir=${path.join(repo, 'ui')}`);
}

const [command, ...args] = process.argv.slice(2);
if (!command) fail('Использование: with-zabbix.ts <команда> [аргументы]');
const result = spawnSync(command, args, { stdio: 'inherit', env: { ...process.env, ZBX: repo } });
if (result.error) fail(`${command}: ${result.error.message}`);
process.exit(result.status ?? 1);
