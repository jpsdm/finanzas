import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../..', import.meta.url));

export default {
  serverExternalPackages: ['@libsql/client'],
  transpilePackages: ['@finanzas/core'],
  // só no build da imagem Docker: o standalone copia o .env para dentro de .next/
  output: process.env.BUILD_STANDALONE ? 'standalone' : undefined,
  outputFileTracingRoot: root,
  turbopack: { root },
  outputFileTracingExcludes: { '*': ['../../data/**', '../../.env*', '.env*'] },
  // o padrão (1 MB) é pequeno para importar um backup
  experimental: { serverActions: { bodySizeLimit: '50mb' } },
};
