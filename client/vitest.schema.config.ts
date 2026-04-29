import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    globals: true,
    environment: 'node',
    clearMocks: true,
    restoreMocks: true,
    mockReset: true,
    include: [
      'src/lib/seoSchema.test.ts',
      'src/homepage/homepage.schema.test.ts',
      'src/seo/schemaRegistry.test.ts',
    ],
    exclude: ['**/node_modules/**', '**/dist/**'],
  },
});
