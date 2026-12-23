import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

const path = (p: string) => fileURLToPath(new URL(p, import.meta.url));

// as regras do app sobre o driver usado no celular
export default defineConfig({
  resolve: { alias: { '@finanzas/core/db/node': path('./packages/core/tests/support/proxy-node.ts') } },
  test: { include: ['packages/core/tests/**/*.test.ts'] },
});
