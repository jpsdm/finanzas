'use client';

import { useRouter } from 'next/navigation';
import { useEffect } from 'react';
import { ChevronDown, Monitor, RefreshCw, Smartphone, Tablet, Trash2 } from 'lucide-react';
import { doForgetDevice, doSyncDevice } from '@/app/actions';
import type { Phone } from '@finanzas/core/sync/phones';
import { ActionButton } from './forms';

const KINDS = { phone: ['Celular', Smartphone], tablet: ['Tablet', Tablet], desktop: ['PC', Monitor] } as const;

/** Um cartão por aparelho; o toque abre o que dá para fazer com ele. */
export function Devices({ phones }: { phones: Phone[] }) {
  const router = useRouter();
  // o aparelho aparece, e o pedido some, sem recarregar a página
  useEffect(() => {
    const timer = setInterval(() => router.refresh(), 5000);
    return () => clearInterval(timer);
  }, [router]);

  if (!phones.length) return <p className="text-xs text-muted">Nenhum aparelho sincronizou ainda.</p>;
  return (
    <ul className="flex w-full flex-col gap-3 text-left">
      {phones.map((p) => {
        const [label, Icon] = KINDS[p.kind ?? 'phone'];
        return (
          <li key={p.device}>
            <details className="group rounded-xl border border-line bg-panel">
              <summary className="flex cursor-pointer items-center gap-3 p-4">
                <Icon size={22} className="shrink-0 text-good" />
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="font-semibold">
                    {label} · {p.model ?? 'modelo não informado'}
                  </span>
                  <span className="text-xs text-muted">IP {p.ip ?? 'não informado'}</span>
                  <span className="text-xs text-muted">
                    {p.lastSyncAt ? `Última sincronização: ${new Date(p.lastSyncAt).toLocaleString('pt-BR')}` : 'Ainda não sincronizou'}
                  </span>
                  {p.wanted && <span className="text-xs text-good">Abra o finanzas no celular para sincronizar.</span>}
                </span>
                <ChevronDown size={18} className="shrink-0 text-muted group-open:rotate-180" />
              </summary>
              <div className="flex flex-wrap justify-end gap-2 border-t border-line p-3">
                <ActionButton action={doSyncDevice} fields={{ device: p.device }} className="btn inline-flex items-center gap-2">
                  <RefreshCw size={15} /> Sincronizar novamente
                </ActionButton>
                <ActionButton
                  action={doForgetDevice}
                  fields={{ device: p.device }}
                  confirm="Este aparelho deixa de sincronizar até ler o QR code de novo. Os dados dele continuam nele."
                  confirmLabel="Esquecer"
                  className="btn inline-flex items-center gap-2 text-bad"
                >
                  <Trash2 size={15} /> Esquecer
                </ActionButton>
              </div>
            </details>
          </li>
        );
      })}
    </ul>
  );
}
