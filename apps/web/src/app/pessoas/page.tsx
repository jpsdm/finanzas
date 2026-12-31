import { doChargeOnly, doForgive, doSettle, doUndoSettle } from '@/app/actions';
import { formatDate } from '@finanzas/core/domain/dates';
import { formatBRL } from '@finanzas/core/domain/money';
import { coverOptions, incomeAvailable, listShares, rankReimbursement } from '@finanzas/core/features/sharing';
import { getView } from '@/features/view';
import { ActionButton, Dialog, Form } from '@/ui/forms';
import { CategoryIcon } from '@/ui/icons';
import { Empty, Page, PageHead } from '@/ui/parts';
import { MoneyInput } from '@/ui/money-input';
import { DateInput } from '@/ui/date-input';

export default async function People() {
  const { db, ledger, people, today } = await getView();
  const shares = await listShares(db);
  const incomes = (await incomeAvailable(db)).slice(0, 60);
  const accounts = ledger.accounts.filter((a) => !a.archived && a.kind === 'account');
  const owed = shares.reduce((sum, x) => sum + x.openCents, 0);
  const done = shares.filter((x) => x.openCents <= 0).reverse().slice(0, 30);

  // o total da compra menos o que os outros ainda vão pagar ou já pagaram
  const mine = (x: (typeof shares)[number]) =>
    x.entry.amountCents -
    shares.filter((o) => o.entryId === x.entryId).reduce((sum, o) => sum + o.amountCents - o.forgivenCents, 0);

  // entradas ordenadas pelo que mais parece o pagamento de alguma das dívidas
  const likely = (open: typeof shares) =>
    incomes
      .map((income) => ({ income, score: Math.max(...open.map((x) => rankReimbursement(x, income))) }))
      .sort((a, b) => b.score - a.score);

  return (
    <Page>
      <PageHead title="Reembolsos">
        <p className="text-sm text-muted">A receber: <strong className="text-warn">{formatBRL(owed)}</strong></p>
      </PageHead>
      <div className="flex flex-col gap-4 p-6">
        {people.map((p) => {
          const open = shares.filter((x) => x.personId === p.id && x.openCents > 0);
          if (!open.length) return null;
          const total = open.reduce((sum, x) => sum + x.openCents, 0);
          const covers = coverOptions(shares, open);
          return (
            <section key={p.id} className="rounded-2xl border border-line p-5">
              <div className="mb-2 flex items-center justify-between gap-2">
                <h2 className="flex items-center gap-3 font-semibold"><CategoryIcon icon="user" color="#4f9cf9" />{p.name} te deve {formatBRL(total)}</h2>
                <Dialog title={`Receber de ${p.name}`} className="btn-primary" label="Receber">
                  <Form action={doSettle} className="flex flex-col gap-3">
                    {open.map((x) => (
                      <label key={x.id} className="flex items-center gap-2 text-sm">
                        <input type="checkbox" name="share" value={x.id} defaultChecked />
                        <span className="flex-1">
                          {x.entry.description}
                          {x.entry.installmentTotal ? ` (${x.entry.installmentNumber}/${x.entry.installmentTotal})` : ''}
                        </span>
                        {formatBRL(x.openCents)}
                      </label>
                    ))}
                    <label className="label">
                      Como recebeu
                      <select name="how" className="field" required defaultValue={likely(open)[0]?.score! >= 45 ? `entry:${likely(open)[0]!.income.id}` : ''}>
                        <option value="">Escolha…</option>
                        {likely(open).map(({ income }) => (
                          <option key={income.id} value={`entry:${income.id}`}>
                            Vincular: {formatDate(income.date)} · {income.description} · {formatBRL(income.availableCents)}
                          </option>
                        ))}
                        {accounts.map((a) => (
                          <option key={a.id} value={`account:${a.id}`}>Criar entrada em {a.name}</option>
                        ))}
                        <option value="cash">Dinheiro em mãos</option>
                      </select>
                    </label>
                    <div className="grid grid-cols-2 gap-3">
                      <label className="label">
                        Valor (vazio = tudo)
                        <MoneyInput name="amount" className="field" />
                      </label>
                      <label className="label">
                        Data
                        <DateInput name="date" defaultValue={today} />
                      </label>
                    </div>
                    <label className="label">
                      Se o valor não quitar tudo
                      <select name="rest" className="field" defaultValue="keep">
                        <option value="keep">O resto continua devendo</option>
                        <option value="forgive">O resto vira despesa minha</option>
                      </select>
                    </label>
                    {covers.length > 0 && (
                      <label className="label">
                        Se {p.name} pagou a mais
                        <select name="cover" className="field" defaultValue="">
                          <option value="">Não inteirou ninguém</option>
                          {covers.map((c) => (
                            <option key={c.personId} value={c.personId}>
                              O que passar inteira {c.name} (deve {formatBRL(c.openCents)})
                            </option>
                          ))}
                        </select>
                      </label>
                    )}
                    <button className="btn-primary justify-center">Registrar recebimento</button>
                  </Form>
                </Dialog>
              </div>
              {open.map((x) => (
                <div key={x.id} className="flex flex-wrap items-center gap-3 border-b border-line/50 py-2 text-sm">
                  <span className="flex-1">
                    {x.entry.description}
                    {x.entry.installmentTotal ? ` (${x.entry.installmentNumber}/${x.entry.installmentTotal})` : ''}
                    <span className="ml-2 text-xs text-muted">{formatDate(x.entry.date)}, minha parte {formatBRL(mine(x))}</span>
                  </span>
                  {x.paidCents > 0 && <span className="text-xs text-good">pago {formatBRL(x.paidCents)}</span>}
                  {x.coveredBy.map((c) => (
                    <span key={c.name} className="text-xs text-muted">{formatBRL(c.cents)} inteirado por {c.name}</span>
                  ))}
                  {x.forgivenCents > 0 && <span className="text-xs text-muted">perdoado {formatBRL(x.forgivenCents)}</span>}
                  <span className="tabular-nums">{formatBRL(x.openCents)}</span>
                  <Dialog title="Cobrar só parte" className="btn-link" label="cobrar só parte">
                    <Form action={doChargeOnly} className="flex flex-col gap-3 text-sm">
                      <p className="text-muted">
                        {p.name} deve {formatBRL(x.openCents)} de {x.entry.description}. O que você não cobrar vira despesa sua.
                      </p>
                      <input type="hidden" name="shareId" value={x.id} />
                      <label className="label">
                        Vou cobrar
                        <MoneyInput name="keep" className="field" defaultValue={(Math.round(x.openCents / 2) / 100).toFixed(2).replace('.', ',')} />
                      </label>
                      <button className="btn-primary justify-center">Salvar</button>
                    </Form>
                  </Dialog>
                  {(x.paidCents > 0 || x.forgivenCents > 0) && (
                    <ActionButton action={doUndoSettle} fields={{ shareId: x.id }} confirm="Os recebimentos e perdões desta dívida são desfeitos." confirmLabel="Desfazer" title="Voltar a cobrar tudo">
                      desfazer
                    </ActionButton>
                  )}
                  <ActionButton action={doForgive} fields={{ shareId: x.id }} confirm="O valor deixa de ser cobrado e vira despesa sua." confirmLabel="Perdoar" title="Perdoar dívida">
                    perdoar
                  </ActionButton>
                </div>
              ))}
            </section>
          );
        })}
        {owed === 0 && <section className="rounded-2xl border border-line p-5"><Empty>Ninguém te deve nada. Use “Dividir” ao lançar uma despesa.</Empty></section>}
        {done.length > 0 && (
          <section className="rounded-2xl border border-line p-5">
            <h2 className="mb-2 font-semibold">Quitados</h2>
            {done.map((x) => (
              <div key={x.id} className="flex items-center gap-3 border-b border-line/50 py-2 text-sm text-muted">
                <span className="flex-1">
                  {x.person.name} · {x.entry.description}
                  <span className="ml-2 text-xs">
                    minha parte {formatBRL(mine(x))}
                    {x.coveredBy.map((c) => `, ${formatBRL(c.cents)} inteirado por ${c.name}`)}
                  </span>
                </span>
                <span>
                  {[x.paidCents > 0 && `pago ${formatBRL(x.paidCents)}`, x.forgivenCents > 0 && `perdoado ${formatBRL(x.forgivenCents)}`].filter(Boolean).join(', ')}
                </span>
                <ActionButton action={doUndoSettle} fields={{ shareId: x.id }} confirm="Os recebimentos e perdões desta dívida são desfeitos." confirmLabel="Reabrir" title="Reabrir dívida">desfazer</ActionButton>
              </div>
            ))}
          </section>
        )}
      </div>
    </Page>
  );
}
