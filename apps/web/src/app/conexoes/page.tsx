import Link from 'next/link';
import { CircleCheck, Link2, Pencil, RefreshCw, Trash2, TriangleAlert } from 'lucide-react';
import { addConnection, chooseBank, removeConnection, syncNow } from '@/app/actions';
import { BANKS } from '@finanzas/core/domain/banks';
import { attempts, nextSyncAt } from '@finanzas/core/features/auto-sync';
import { clientFromEnv } from '@finanzas/core/features/sync';
import { getView } from '@/features/view';
import { BankLogo } from '@/ui/bank-logo';
import { ActionButton, Dialog, Form } from '@/ui/forms';
import { Page } from '@/ui/parts';

const when = (time: number) => new Date(time).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo', dateStyle: 'short', timeStyle: 'short' });
const next = (c: { id: number; lastSyncAt: string | null }) => nextSyncAt(c, attempts.get(c.id));

export default async function Connections() {
  const { ledger, connections, logos } = await getView();
  const client = clientFromEnv();
  const listed = client ? (await client.connectors().catch(() => [])).map((c) => c.name) : [];
  const banks = [...new Set([...(listed.length ? listed : []), ...BANKS.map((b) => b.name)])].sort((a, b) => a.localeCompare(b, 'pt-BR'));

  return (
    <Page>
      <div className="p-7">
        <h1 className="text-2xl font-semibold">Conexão Bancária</h1>
        <p className="mt-3 max-w-md text-sm text-muted">Conecte sua instituição bancária e tenha suas contas e cartões disponíveis para importação.</p>
        {!client && <p className="mt-3 text-sm text-warn">Preencha o Client ID e o Client Secret no arquivo .env.local e reinicie o app.</p>}
        <h2 className="mt-8 mb-4 text-lg font-semibold">Conexões ativas</h2>
        <div className="grid gap-4 lg:grid-cols-2">
          {connections.map((c) => {
            const own = ledger.accounts.filter((a) => a.connectionId === c.id);
            const logo = own[0] ? logos.get(own[0].id)! : { color: c.bankColor ?? '#6f6e6a', logo: c.bankLogo };
            const title = c.bankName ?? c.name;
            return (
              <section key={c.id} className="rounded-2xl border border-line p-5">
                <div className="flex items-center gap-3">
                  <BankLogo {...logo} connected={false} size={42} />
                  <div className="min-w-0 flex-1">
                    <p className="flex items-center gap-2 font-semibold">
                      {title}
                      <Dialog title="Escolher banco" className="cursor-pointer text-muted hover:text-ink" label={<Pencil size={14} />}>
                        <Form action={chooseBank} className="flex flex-col gap-3">
                          <input type="hidden" name="id" value={c.id} />
                          <label className="label">
                            Banco desta conexão
                            <select name="bank" className="field" defaultValue={c.bankLocked ? (c.bankName ?? '') : ''}>
                              <option value="">Detectar automaticamente</option>
                              {banks.map((b) => (
                                <option key={b}>{b}</option>
                              ))}
                            </select>
                          </label>
                          <p className="text-xs text-muted">A detecção automática vale na próxima sincronização.</p>
                          <button className="btn-primary">Salvar</button>
                        </Form>
                      </Dialog>
                    </p>
                    <p className="truncate text-xs text-muted">{own.map((a) => a.name).join(', ') || 'Sem contas ainda'}</p>
                  </div>
                  <span className={`flex items-center gap-1.5 rounded-lg bg-inset px-2.5 py-1.5 text-xs ${c.lastError ? 'text-bad' : 'text-ink'}`}>
                    {c.lastError ? <TriangleAlert size={13} /> : <CircleCheck size={13} className="text-good" />}
                    {c.lastError ? 'Com erro' : c.lastSyncAt ? 'Tudo atualizado' : 'Nunca sincronizado'}
                  </span>
                </div>
                {c.lastError && <p className="mt-3 text-sm text-bad">{c.lastError}</p>}
                <dl className="mt-3 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-xs text-muted">
                  <dt>Última sincronização</dt>
                  <dd>{c.lastSyncAt ? when(Date.parse(c.lastSyncAt)) : 'nunca'}</dd>
                  <dt>Próxima automática</dt>
                  <dd>{!client ? 'desligada' : next(c) <= Date.now() ? 'em instantes' : when(next(c))}</dd>
                </dl>
                <div className="mt-4 flex flex-wrap items-center gap-2">
                  <Link href={own[0]?.kind === 'card' ? '/cartoes' : '/contas'} className="btn !border-accent !text-good">
                    Ver carteiras
                  </Link>
                  <ActionButton action={syncNow} fields={{ id: c.id }} className="btn" inline>
                    <RefreshCw size={15} /> Sincronizar
                  </ActionButton>
                  <span className="ml-auto">
                    <ActionButton action={removeConnection} fields={{ id: c.id }} className="btn-icon !w-auto min-w-10 px-2" title="Remover conexão" confirm="O banco deixa de sincronizar. Os lançamentos já importados continuam no app." confirmLabel="Remover">
                      <Trash2 size={16} />
                    </ActionButton>
                  </span>
                </div>
                <div className="mt-3">
                  <ActionButton
                    action={syncNow}
                    fields={{ id: c.id, refresh: '1' }}
                    className="cursor-pointer text-xs text-muted hover:text-ink"
                    title="Pede à Pluggy que busque agora no banco. Depois, sincronize."
                  >
                    Forçar atualização no banco
                  </ActionButton>
                </div>
              </section>
            );
          })}
          <div className="flex min-h-44 items-center justify-center rounded-2xl border border-dashed border-line">
            <Dialog
              title="Conectar novo banco"
              className="btn-primary"
              label={
                <>
                  <Link2 size={16} /> Conectar novo banco
                </>
              }
            >
              <ol className="mb-4 list-decimal space-y-1 pl-5 text-sm text-muted">
                <li>Em meu.pluggy.ai, conecte o banco e abra “Acesso à API”.</li>
                <li>Copie o itemId do banco e cole abaixo.</li>
              </ol>
              <Form action={addConnection} className="flex flex-col gap-3">
                <label className="label">
                  itemId do banco
                  <input name="itemId" className="field" required />
                </label>
                <button className="btn-primary">Conectar e importar</button>
              </Form>
            </Dialog>
          </div>
        </div>
      </div>
    </Page>
  );
}
