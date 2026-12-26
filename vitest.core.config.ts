import { defineConfig } from 'vitest/config';

/** The core alone, without network and processes: fast enough for mutation tests. */
export default defineConfig({ test: { include: ['test/core/**/*.test.ts'], maxWorkers: 2 } });
