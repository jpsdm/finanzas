/** Roda uma vez quando o servidor sobe. Não espera a sincronização para o app ficar pronto. */
export async function register() {
  if (process.env.NEXT_RUNTIME === 'nodejs') {
    const { startAutoSync } = await import('@/features/auto-sync');
    startAutoSync();
  }
}
