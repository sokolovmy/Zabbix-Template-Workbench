import { defineConfig } from 'vitest/config';

export default defineConfig(({ mode }) => ({
  test: {
    include: mode === 'select' ? ['test/compat/select.ts'] : ['test/compat/**/*.test.ts'],
    testTimeout: 120_000,
    // `--mode full` – все шаблоны, иначе быстрый набор.
    env: {
      COMPAT_FULL: mode === 'full' || mode === 'select' ? '1' : '',
      COMPAT_COVER: mode === 'cover' ? '1' : '',
    },
  },
}));
