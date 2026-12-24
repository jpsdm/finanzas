import { requireOptionalNativeModule } from 'expo';
import { formatBRL } from '@finanzas/core/domain/money';

// no Expo Go não há widgets, e importar o pacote lá derruba o app
// e um widget com problema não pode impedir o app de abrir
function load(): typeof import('./widgets-layout') | null {
  if (!requireOptionalNativeModule('ExpoWidgets')) return null;
  try {
    return require('./widgets-layout');
  } catch (error) {
    console.warn('finanzas: widgets indisponíveis', error);
    return null;
  }
}
const layouts = load();

export function refreshWidgets(snapshot: { balanceCents: number; spentCents: number; at: number }) {
  if (!layouts) return;
  const at = new Date(snapshot.at);
  const two = (n: number) => String(n).padStart(2, '0');
  void (async () => {
    // o olho fechado fica guardado no próprio widget: não pode reabrir a cada lançamento
    const timeline = await layouts.balance.getTimeline();
    layouts.balance.updateSnapshot({
      balance: formatBRL(snapshot.balanceCents),
      spent: formatBRL(snapshot.spentCents),
      at: `${two(at.getDate())}/${two(at.getMonth() + 1)} ${two(at.getHours())}:${two(at.getMinutes())}`,
      hidden: timeline.at(-1)?.props.hidden ?? false,
    });
  })().catch((error) => console.warn('finanzas: widget não atualizado', error));
}
