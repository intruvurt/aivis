import { defineConfig } from 'vitest/config';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export default defineConfig({
    resolve: {
        alias: [
            { find: '@aivis/shared-types/server', replacement: path.resolve(__dirname, 'shared', 'dist', 'server-index.js') },
            { find: '@aivis/shared-types', replacement: path.resolve(__dirname, 'shared', 'dist', 'index.js') },
            { find: /^@aivis\/shared-types\/(.*)$/, replacement: path.resolve(__dirname, 'shared', 'dist') + '/$1.js' },
        ],
    },
    test: {
        environment: 'node',
        include: ['server/src/tests/**/*.test.ts'],
    },
});
