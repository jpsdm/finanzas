export default {
  serverExternalPackages: ['@libsql/client'],
  // só no build da imagem Docker: o standalone copia o .env para dentro de .next/
  output: process.env.BUILD_STANDALONE ? 'standalone' : undefined,
  outputFileTracingExcludes: { '*': ['data/**', '.env*'] },
  // o padrão (1 MB) é pequeno para importar um backup
  experimental: { serverActions: { bodySizeLimit: '50mb' } },
};
