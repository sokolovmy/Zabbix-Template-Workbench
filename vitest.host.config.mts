import { defineConfig } from 'vitest/config';
import { fileURLToPath } from 'node:url';

export default defineConfig({
  resolve: {
    alias: { vscode: fileURLToPath(new URL('test/host/fake-vscode.ts', import.meta.url)) },
  },
  test: { include: ['test/host/**/*.test.ts'] },
});
