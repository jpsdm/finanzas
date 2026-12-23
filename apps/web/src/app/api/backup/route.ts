import { getDb } from '@/db/client';
import { today } from '@finanzas/core/domain/dates';
import { exportBackup } from '@/features/backup';

export async function GET(request: Request) {
  // só a própria tela do app baixa os dados
  const from = request.headers.get('sec-fetch-site');
  if (from && from !== 'same-origin' && from !== 'none') return new Response(null, { status: 403 });
  return new Response(await exportBackup(await getDb()), {
    headers: {
      'content-type': 'application/vnd.sqlite3',
      'content-disposition': `attachment; filename="finanzas-${today()}.db"`,
      'cache-control': 'no-store',
    },
  });
}
