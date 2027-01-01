import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    include: [
      'src/lib/editor/**/*.test.ts',
      'src/lib/ai/**/*.test.ts',
      'src/lib/content/copy-full-text.test.ts',
      'src/lib/content/lexical.test.ts',
    ],
  },
});
