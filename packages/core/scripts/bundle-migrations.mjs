// o celular não lê arquivos .sql: as migrations viram um módulo
import { readFileSync, writeFileSync } from 'node:fs';

const at = (path) => new URL(`../${path}`, import.meta.url);
const { entries } = JSON.parse(readFileSync(at('drizzle/meta/_journal.json'), 'utf8'));
const list = entries.map(({ tag, when }) => ({
  tag,
  when,
  statements: readFileSync(at(`drizzle/${tag}.sql`), 'utf8').replace(/\r\n/g, '\n').split('--> statement-breakpoint'),
}));
writeFileSync(at('src/db/migrations.gen.ts'), `// gerado por scripts/bundle-migrations.mjs: não edite\nexport const migrations = ${JSON.stringify(list, null, 2)};\n`);
