import fs from 'node:fs';
import esbuild, { type BuildOptions } from 'esbuild';

// `--production` – бандлы для .vsix: минификация, без карт кода.
const production = process.argv.includes('--production');
const output = { minify: production, sourcemap: !production };

const shared: BuildOptions = {
  bundle: true,
  platform: 'node',
  target: 'node18',
  format: 'cjs',
  // jsonc-parser: main – UMD-сборка с ленивым require("./impl/format"),
  // который esbuild не разрешает (карточка P3); module – ESM, бандлится целиком.
  mainFields: ['module', 'main'],
  ...output,
  logLevel: 'info',
};

const extensionConfig: BuildOptions = {
  ...shared,
  entryPoints: ['src/extension/extension.ts'],
  outfile: 'dist/extension.js',
  external: ['vscode'],
};

const testsConfig: BuildOptions = {
  ...shared,
  entryPoints: [
    'test/integration/runTest.ts',
    'test/integration/suite/index.ts',
    'test/integration/suite/extension.test.ts',
    'test/integration/suite/diagnostics.test.ts',
    'test/integration/suite/api.test.ts',
  ],
  outdir: 'dist/test',
  external: ['vscode', 'mocha', '@vscode/test-electron'],
};

// Бандл webview панели «Свойства» (рендерер формы + обмен сообщениями).
const webviewConfig: BuildOptions = {
  bundle: true,
  platform: 'browser',
  target: 'es2022',
  format: 'iife',
  ...output,
  logLevel: 'info',
  entryPoints: ['src/webview/form/webview.ts'],
  outfile: 'dist/webview/properties.js',
};

// Карточки V2/V3: неизвестный $fn в схемах 5.0–8.2 роняет сборку.
const hookCheckConfig: BuildOptions = {
  ...shared,
  entryPoints: ['scripts/check-schema-hooks.ts'],
  outfile: 'dist/check-schema-hooks.js',
};

/**
 * Схемы для пакета: без отступов (8 МБ → 1 МБ). В репозитории они остаются
 * читаемыми; `functions.json` нужен только при сборке и в пакет не идёт.
 */
function minifySchemas(): void {
  fs.rmSync('dist/schemas', { recursive: true, force: true });
  if (!production) return;
  fs.mkdirSync('dist/schemas', { recursive: true });
  for (const name of fs.readdirSync('schemas')) {
    if (!/^\d+\.\d+\.json$/.test(name)) continue;
    const schema: unknown = JSON.parse(fs.readFileSync(`schemas/${name}`, 'utf8'));
    fs.writeFileSync(`dist/schemas/${name}`, JSON.stringify(schema));
  }
}

async function main() {
  minifySchemas();
  if (process.argv.includes('--watch')) {
    const contexts = await Promise.all([
      esbuild.context(extensionConfig),
      esbuild.context(testsConfig),
      esbuild.context(webviewConfig),
    ]);
    await Promise.all(contexts.map((context) => context.watch()));
  } else {
    await Promise.all([
      esbuild.build(extensionConfig),
      ...(production ? [] : [esbuild.build(testsConfig)]),
      esbuild.build(webviewConfig),
      esbuild.build(hookCheckConfig),
    ]);
    // Ошибка чекера (код != 0) бросает исключение и валит сборку.
    require('node:child_process').execFileSync(process.execPath, ['dist/check-schema-hooks.js'], {
      stdio: 'inherit',
    });
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
