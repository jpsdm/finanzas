// `next` com o .env da raiz do monorepo. `node --env-file` não serve: o `next dev` repassa as opções
// ao processo filho por NODE_OPTIONS, onde elas são proibidas.
import { fileURLToPath } from 'node:url';

// quem já está definido vale mais; por isso o .env.local vem antes
for (const file of ['../../../.env.local', '../../../.env']) {
  try {
    process.loadEnvFile(fileURLToPath(new URL(file, import.meta.url)));
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
}
await import('next/dist/bin/next');
