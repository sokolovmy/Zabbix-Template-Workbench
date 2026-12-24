import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['test/unit/**/*.test.ts', 'test/forms/**/*.spec.ts', 'test/webview/**/*.test.ts'],
  },
});
