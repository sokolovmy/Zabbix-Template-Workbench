const esbuild = require('esbuild');

const shared = {
  bundle: true,
  platform: 'node',
  target: 'node18',
  format: 'cjs',
  sourcemap: true,
  logLevel: 'info',
};

const extensionConfig = {
  ...shared,
  entryPoints: ['src/extension/extension.ts'],
  outfile: 'dist/extension.js',
  external: ['vscode'],
};

const testsConfig = {
  ...shared,
  entryPoints: [
    'test/integration/runTest.ts',
    'test/integration/suite/index.ts',
    'test/integration/suite/extension.test.ts',
    'test/integration/suite/diagnostics.test.ts',
  ],
  outdir: 'dist/test',
  external: ['vscode', 'mocha', '@vscode/test-electron'],
};

// Карточка V2: неизвестный $fn в схемах 7.0+ роняет сборку.
const hookCheckConfig = {
  ...shared,
  entryPoints: ['scripts/check-schema-hooks.ts'],
  outfile: 'dist/check-schema-hooks.js',
};

async function main() {
  if (process.argv.includes('--watch')) {
    const contexts = await Promise.all([
      esbuild.context(extensionConfig),
      esbuild.context(testsConfig),
    ]);
    await Promise.all(contexts.map((context) => context.watch()));
  } else {
    await Promise.all([
      esbuild.build(extensionConfig),
      esbuild.build(testsConfig),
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
