import { defineConfig } from 'vitest/config';
import path from 'node:path';

export default defineConfig({
  resolve: { alias: { vscode: path.resolve(__dirname, 'test/host/fake-vscode.ts') } },
  test: { include: ['test/host/**/*.test.ts'] },
});
