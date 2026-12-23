import { File, Paths } from 'expo-file-system';
import { shareAsync } from 'expo-sharing';
import { deserializeDatabaseAsync, openDatabaseAsync } from 'expo-sqlite';
import { getDb } from './db';

/** Cópia do banco para guardar fora do app, sem a chave de pareamento. */
export async function exportBackup() {
  await getDb();
  const source = await openDatabaseAsync('finanzas.db');
  const bytes = await source.serializeAsync();
  // cópia em memória não abre em modo WAL: os dois bytes do cabeçalho voltam ao diário comum
  bytes[18] = bytes[19] = 1;
  const copy = await deserializeDatabaseAsync(bytes);
  const rows = await copy.getAllAsync<{ type: string; name: string }>("SELECT type, name FROM sqlite_master WHERE type IN ('table','trigger') AND name LIKE 'sync!_%' ESCAPE '!'");
  for (const type of ['trigger', 'table']) {
    for (const row of rows.filter((r) => r.type === type)) await copy.execAsync(`DROP ${type.toUpperCase()} "${row.name}"`);
  }
  // sem isto a chave continuaria legível nas páginas livres
  await copy.execAsync('VACUUM');
  const file = new File(Paths.cache, `finanzas-${new Date().toISOString().slice(0, 10)}.db`);
  if (file.exists) file.delete();
  file.create();
  file.write(await copy.serializeAsync());
  await copy.closeAsync();
  await shareAsync(file.uri, { mimeType: 'application/octet-stream', dialogTitle: 'Guardar backup' });
}
