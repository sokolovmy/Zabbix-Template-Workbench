/**
 * Проверка выпуска: упаковка расширения через vsce и проверка
 * состава `.vsix` без Electron.
 *
 * 1. `vsce package` → `<name>-<version>.vsix`.
 * 2. Распаковка и проверка: все рантайм-файлы на месте (бандлы dist, стили
 *    webview, schemas, metadata, media), артефакты разработки отсутствуют.
 * 3. Smoke-require `dist/extension.js` с заглушкой модуля `vscode`
 *    (модуль загружается без VS Code).
 *
 * Запуск: npm run check:vsix
 */
import { execFileSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

const root = process.cwd();
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')) as {
  name: string;
  version: string;
};
const vsixPath = path.join(root, `${pkg.name}-${pkg.version}.vsix`);

// Рантайм-файлы, которые расширение читает из каталога установки
// (properties.ts: dist/webview + src/webview/styles; diagnostics/complete/edit:
// schemas; hover: metadata; package.json: media).
const REQUIRED = [
  'dist/extension.js',
  'dist/webview/properties.js',
  'src/webview/styles/themes.css',
  'src/webview/styles/zbx-form.css',
  'media/zabbix.svg',
  'syntaxes/language-configuration.json',
  'syntaxes/zabbix-expression.tmLanguage.json',
  'metadata/fields.json',
  'LICENSE',
  'README.md',
  'package.json',
];

// Артефакты разработки: в .vsix попадать не должны.
const FORBIDDEN = [
  'test',
  'scripts',
  'docs',
  '.zabbix',
  '.vscode-test',
  '.github',
  '.vscode',
  'node_modules',
  'tsconfig.json',
  'vitest.config.mts',
  'package-lock.json',
  'zabbix.lock',
  '.prettierrc',
  '.prettierignore',
  'dist/test',
  'dist/reference',
  'dist/webview/preview.js',
  'src/core',
  'src/extension',
];

function main(): void {
  execFileSync(
    'npx',
    ['vsce', 'package', '--readme-path', 'README.marketplace.md', '--out', vsixPath],
    {
      cwd: root,
      stdio: 'inherit',
    },
  );

  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'vsix-check-'));
  try {
    execFileSync('unzip', ['-o', '-q', vsixPath, '-d', tmp], { stdio: 'inherit' });

    // Содержимое .vsix лежит под каталогом `extension/` (корень установки).
    const inner = path.join(tmp, 'extension');
    const problems: string[] = [];
    const present = (rel: string) => fs.existsSync(path.join(inner, rel));

    for (const rel of REQUIRED) {
      // vsce v4 кладёт лицензию как LICENSE.txt, readme – как readme.md
      // (регистр важен только на case-sensitive ФС).
      const ok =
        rel === 'LICENSE'
          ? present('LICENSE') || present('LICENSE.txt')
          : rel === 'README.md'
            ? present('README.md') || present('readme.md')
            : present(rel);
      if (!ok) problems.push(`нет в пакете: ${rel}`);
    }

    // Схемы всех версий – в пакете, минифицированные (functions.json не нужен).
    for (const f of fs.readdirSync(path.join(root, 'schemas'))) {
      if (f === 'functions.json') continue;
      if (!present(path.join('dist', 'schemas', f))) {
        problems.push(`нет в пакете: dist/schemas/${f}`);
      }
    }

    for (const rel of FORBIDDEN) {
      if (present(rel)) problems.push(`лишнее в пакете: ${rel}`);
    }

    const innerPkg = JSON.parse(fs.readFileSync(path.join(inner, 'package.json'), 'utf8')) as {
      name?: string;
      version?: string;
    };
    if (innerPkg.name !== pkg.name || innerPkg.version !== pkg.version) {
      problems.push('package.json в пакете: имя/версия не совпадают');
    }

    // Smoke-require: бандл загружается с заглушкой модуля `vscode`. Заглушка –
    // настоящий модуль в node_modules рядом с бандлом (Node 26: Module._load –
    // геттер, патчить его нельзя); разрешение идёт по дереву каталогов.
    const stubDir = path.join(inner, 'node_modules', 'vscode');
    fs.mkdirSync(stubDir, { recursive: true });
    fs.writeFileSync(
      path.join(stubDir, 'package.json'),
      JSON.stringify({ name: 'vscode', version: '0.0.0', main: 'index.js' }),
    );
    fs.writeFileSync(
      path.join(stubDir, 'index.js'),
      [
        'const stub = new Proxy(function stub() {}, {',
        '  get: (_target, prop) => (prop === "then" ? undefined : stub),',
        '  apply: () => stub,',
        '});',
        'module.exports = stub;',
        '',
      ].join('\n'),
    );
    try {
      const mod = require(path.join(inner, 'dist', 'extension.js')) as {
        activate?: unknown;
        deactivate?: unknown;
      };
      if (typeof mod.activate !== 'function' || typeof mod.deactivate !== 'function') {
        problems.push('dist/extension.js: нет activate/deactivate');
      }
    } catch (e) {
      problems.push(`dist/extension.js не загружается: ${e instanceof Error ? e.message : e}`);
    }

    if (problems.length > 0) {
      console.error(`\ncheck:vsix – проблем: ${problems.length}`);
      for (const p of problems.slice(0, 10)) console.error(`  - ${p}`);
      process.exitCode = 1;
      return;
    }
    const sizeKiB = (fs.statSync(vsixPath).size / 1024).toFixed(0);
    console.log(`check:vsix OK: ${path.basename(vsixPath)} (${sizeKiB} KiB)`);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

main();
