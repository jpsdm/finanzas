/** Roda uma vez quando o servidor sobe. Não espera a sincronização para o app ficar pronto. */
export async function register() {
  if (process.env.NEXT_RUNTIME === 'nodejs') {
    const { startAutoSync } = await import('@finanzas/core/features/auto-sync');
    const { getDb } = await import('@/db/client');
    startAutoSync(getDb);
  }
}
