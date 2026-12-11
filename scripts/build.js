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
  ],
  outdir: 'dist/test',
  external: ['vscode', 'mocha', '@vscode/test-electron'],
};

async function main() {
  if (process.argv.includes('--watch')) {
    const contexts = await Promise.all([
      esbuild.context(extensionConfig),
      esbuild.context(testsConfig),
    ]);
    await Promise.all(contexts.map((context) => context.watch()));
  } else {
    await Promise.all([esbuild.build(extensionConfig), esbuild.build(testsConfig)]);
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
