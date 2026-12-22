import { classifierFromEnv } from '@finanzas/core/ai/client';
import { getDb } from '@/db/client';
import { aiSettings } from '@finanzas/core/features/settings';
import { suggestCategory } from '@finanzas/core/features/suggest';

/** Rota em vez de server action: uma IA lenta não pode segurar o botão de salvar. */
export async function POST(request: Request) {
  // exigir JSON impede que outra página dispare chamadas pagas
  if (!request.headers.get('content-type')?.startsWith('application/json')) return new Response(null, { status: 415 });
  const { description, type, ai } = (await request.json()) as { description?: string; type?: string; ai?: boolean };
  if (typeof description !== 'string' || (type !== 'expense' && type !== 'income')) return new Response(null, { status: 400 });
  try {
    const db = await getDb();
    const { suggest } = await aiSettings(db);
    const classify = suggest && ai ? classifierFromEnv(8000) : null;
    const found = await suggestCategory(db, description.slice(0, 120), type, classify, suggest);
    return Response.json(found ?? {});
  } catch {
    return Response.json({});
  }
}
