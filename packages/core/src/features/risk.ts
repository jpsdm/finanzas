import type { Chat } from '@finanzas/core/ai/client';
import type { Db } from '@finanzas/core/db/types';
import { addDays, addMonths, daysInMonth, monthOf } from '@finanzas/core/domain/dates';
import { formatBRL } from '@finanzas/core/domain/money';
import {
  bandOf, combine, DEBT_SHARE_REFERENCE, FACTORS, factorScore, median, quantile, type FactorId,
} from '@finanzas/core/domain/score';
import { loadPlan, withProjectedInstallments } from './planning';
import { pendingReconciliation } from './reconciliation';
import { breakdown, cardAvailable, invoice, monthTotals, ownAmounts, type Ledger } from './reports';
import { listShares } from './sharing';

/** Menos meses fechados que isto não dão um número honesto. */
export const MIN_MONTHS = 3;

type Entry = Ledger['entries'][number];

const percent = (x: number) => `${Math.round(x * 100)}%`;
const decimal = (x: number) => x.toFixed(1).replace('.', ',');
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
/** juros e multas cobrados são sinal de atraso ou de rotativo; juros recebidos não contam */
const isCharge = (description: string) =>
  /\b(juros|multa|mora|rotativo)\b|encargos? (de|por) atraso/i.test(description.replace(/sem (juros|multa)/gi, ''));
const isLoan = (description: string) => /empr[eé]stimo|financiamento|cons[oó]rcio|credi[aá]rio/i.test(description);
/** parcelado no cartão vale pelo mês da fatura, que é quando o dinheiro sai */
const cashMonth = (e: Entry) => e.invoiceMonth ?? monthOf(e.date);

export type Factor = { id: FactorId; label: string; weight: number; score: number | null; value: string; tip: string };
export type Alert = { kind: 'risk' | 'opportunity'; severity: 'high' | 'medium' | 'low'; title: string; detail: string };
export type ForecastMonth = { month: string; partial: boolean; lowCents: number; expectedCents: number; highCents: number };

/** Meses inteiros com histórico, do mais antigo ao mais novo, sem o primeiro (costuma vir pela metade). */
export function closedMonths(ledger: Ledger, today: string): string[] {
  const running = monthOf(today);
  const first = ledger.entries.reduce((min, e) => (monthOf(e.date) < min ? monthOf(e.date) : min), running);
  const months: string[] = [];
  for (let m = addMonths(running, -1); m > first && months.length < 12; m = addMonths(m, -1)) months.unshift(m);
  return months;
}

/** Quanto do limite dos cartões está tomado; null sem nenhum limite conhecido. */
function limitUse(ledger: Ledger, today: string) {
  let limit = 0;
  let used = 0;
  for (const card of ledger.accounts.filter((a) => !a.archived && a.kind === 'card' && a.limitCents)) {
    // conta fixa que ainda não venceu não toma limite
    const happened = card.pluggyAccountId
      ? ledger
      : { ...ledger, entries: ledger.entries.filter((e) => !e.recurrenceId || e.date <= today) };
    const available = cardAvailable(happened, card.id);
    if (available === null) continue;
    limit += card.limitCents!;
    used += Math.min(card.limitCents!, Math.max(0, card.limitCents! - available));
  }
  return limit ? { limit, used, share: used / limit } : null;
}

export async function loadReport(db: Db, ledger: Ledger, today: string) {
  const running = monthOf(today);
  const next = addMonths(running, 1);
  const projected = withProjectedInstallments(ledger, today);
  const [plan, { suggestions }, shares] = await Promise.all([loadPlan(db, ledger, today), pendingReconciliation(db), listShares(db)]);
  const kindOf = (id: number) => ledger.accountById.get(id)?.kind;

  const months = closedMonths(ledger, today);
  const recent = months.slice(-6);
  const totals = new Map(months.map((m) => [m, monthTotals(ledger, m)]));
  const salaryRules = new Set(plan.incomeRecurrences.filter((r) => r.salary).map((r) => r.id));
  const salary = ledger.entries
    .filter((e) => e.type === 'income' && e.recurrenceId && salaryRules.has(e.recurrenceId) && monthOf(e.date) === next)
    .reduce((sum, e) => sum + e.amountCents, 0);
  const incomeCents = salary || median(recent.map((m) => totals.get(m)!.income));
  const expenseCents = median(recent.map((m) => totals.get(m)!.expense));
  const enough = months.length >= MIN_MONTHS && incomeCents > 0;

  // ---- compromissos do mês que vem
  const installment = (e: Entry) => e.type === 'expense' && (e.installmentTotal ?? 0) > 1;
  const debtItems = projected.entries.filter(
    (e) => e.type === 'expense' && cashMonth(e) === next && (installment(e) || (e.recurrenceId && isLoan(e.description))),
  );
  const debtCents = debtItems.reduce((sum, e) => sum + e.amountCents, 0);
  const fixedCents = projected.entries
    .filter((e) => e.type === 'expense' && e.recurrenceId && !installment(e) && !isLoan(e.description) && cashMonth(e) === next)
    .reduce((sum, e) => sum + e.amountCents, 0);

  // ---- pagamentos
  const since = `${addMonths(running, -12)}-01`;
  const charges = ledger.entries.filter((e) => e.type === 'expense' && e.date >= since && e.date <= today && isCharge(e.description));
  let latePayments = 0;
  for (const card of ledger.accounts.filter((a) => a.kind === 'card')) {
    for (const month of months) {
      const paid = ledger.entries.filter((e) => e.type === 'transfer' && e.toAccountId === card.id && e.paid && e.invoiceMonth === month);
      // três dias de folga para fim de semana e compensação
      const deadline = addDays(invoice(ledger, card.id, month).dueDate, 3);
      if (paid.length && paid.every((e) => e.date > deadline)) latePayments++;
    }
  }
  const pastDue = ledger.entries.filter(
    (e) =>
      e.type === 'expense' && !e.paid && e.source === 'manual' && e.date < today && e.date >= since &&
      kindOf(e.accountId) === 'account' && !suggestions.has(e.id),
  );
  // em conta conectada, previsto sem baixa costuma ser só falta de conciliar: avisa, sem tirar nota
  const connected = (e: Entry) => Boolean(ledger.accountById.get(e.accountId)?.pluggyAccountId);
  const overdue = pastDue.filter((e) => !connected(e));
  const unconfirmed = pastDue.filter(connected);

  const limit = limitUse(ledger, today);
  const balanceCents = plan.balanceCents;
  const reserveMonths = expenseCents > 0 ? Math.max(0, balanceCents) / expenseCents : null;
  const withIncome = recent.map((m) => totals.get(m)!).filter((t) => t.income > 0);
  const surplusRate = withIncome.length ? median(withIncome.map((t) => Math.round(((t.income - t.expense) / t.income) * 10000))) / 10000 : null;
  const debtShare = incomeCents > 0 ? debtCents / incomeCents : null;

  const factor = (id: FactorId, score: number | null, value: string, tip: string): Factor => ({
    id, ...FACTORS[id], score: score === null ? null : Math.round(score), value, tip,
  });
  const events = charges.length + latePayments;
  const factors: Factor[] = [
    factor(
      'payments',
      factorScore.payments(events, overdue.length),
      events || overdue.length
        ? `${plural(events, 'atraso ou cobrança de juros', 'atrasos ou cobranças de juros')} em 12 meses, ${plural(overdue.length, 'conta vencida', 'contas vencidas')}`
        : 'Nenhum atraso ou juros encontrado',
      overdue.length ? 'Pague ou marque como pagas as contas vencidas.' : 'Pague o total da fatura até o vencimento.',
    ),
    factor(
      'debt',
      debtShare === null ? null : factorScore.debt(debtShare),
      debtShare === null ? 'Sem renda registrada' : `${percent(debtShare)} da renda (${formatBRL(debtCents)} no mês que vem)`,
      'Abaixo de 30% é o que os bancos costumam aceitar; evite parcelas novas.',
    ),
    factor(
      'limit',
      limit ? factorScore.limit(limit.share) : null,
      limit ? `${percent(limit.share)} de ${formatBRL(limit.limit)}` : 'Nenhum cartão com limite informado',
      'Usar até 30% do limite pesa pouco.',
    ),
    factor(
      'reserve',
      reserveMonths === null ? null : factorScore.reserve(reserveMonths),
      reserveMonths === null ? 'Sem despesas para comparar' : `${decimal(reserveMonths)} meses de despesas em saldo`,
      'De 3 a 6 meses de despesas guardados dão folga para imprevistos.',
    ),
    factor(
      'surplus',
      surplusRate === null ? null : factorScore.surplus(surplusRate),
      surplusRate === null ? 'Sem meses com renda' : `${percent(surplusRate)} da renda nos últimos meses`,
      'Guardar 20% da renda ou mais dá a nota máxima.',
    ),
  ];
  const combined = combine(Object.fromEntries(factors.map((f) => [f.id, f.score])) as Record<FactorId, number | null>);
  const score = enough ? combined.score : null;

  // ---- previsão: o que já está marcado + o gasto e a renda variáveis dos meses anteriores
  const own = ownAmounts(ledger);
  // só parcela fica fora do costume: salário e contas fixas cadastrados há pouco já estão no histórico
  // sem a marca de recorrência, e por isso o que está agendado é descontado do costume, não somado a ele
  const isFixed = (e: Entry) => (e.installmentTotal ?? 0) > 1;
  const variable = (m: string, side: 'expense' | 'income', source: Entry[] = ledger.entries) =>
    source.filter((e) => monthOf(e.date) === m && !isFixed(e)).reduce((sum, e) => sum + own(e)[side], 0);
  const spent = recent.map((m) => variable(m, 'expense'));
  const extra = recent.map((m) => variable(m, 'income'));
  const spread = spent.length >= MIN_MONTHS;
  const [spentLow, spentMid, spentHigh] = [quantile(spent, spread ? 0.25 : 0), median(spent), quantile(spent, spread ? 0.75 : 1)];
  const extraMid = median(extra);

  const forecast: ForecastMonth[] = [];
  if (enough) {
    const totalsSoFar = { low: balanceCents, mid: balanceCents, high: balanceCents };
    for (let n = 0; n <= 6; n++) {
      const month = addMonths(running, n);
      let known = 0;
      // o que da estimativa variável já está lançado neste mês, para não contar de novo
      let spentAlready = 0;
      let earnedAlready = 0;
      for (const e of projected.entries) {
        if (e.type === 'transfer' || kindOf(e.accountId) !== 'account') continue;
        const inMonth = monthOf(e.date) === month;
        // no mês corrente falta o que não foi pago: a despesa vencida ainda vai sair; a receita que não caiu, não se conta
        const pending =
          n === 0
            ? !e.paid && !suggestions.has(e.id) && e.date >= (e.type === 'income' ? today : since) && monthOf(e.date) <= month
            : inMonth;
        if (pending) known += e.type === 'income' ? e.amountCents : -e.amountCents;
        if (isFixed(e)) continue;
        if (inMonth && pending) spentAlready += own(e).expense;
        // renda do mês já recebida ou agendada sai da renda de costume
        if (inMonth && (n === 0 || pending)) earnedAlready += own(e).income;
      }
      for (const card of projected.accounts.filter((a) => !a.archived && a.kind === 'card')) {
        const bill = invoice(projected, card.id, month);
        if (n === 0 && bill.dueDate < today) continue;
        known -= bill.open;
        if (n > 0) spentAlready += bill.items.filter((e) => e.accountId === card.id && !isFixed(e)).reduce((sum, e) => sum + own(e).expense, 0);
      }
      const share = n === 0 ? 1 - Number(today.slice(8)) / daysInMonth(running) : 1;
      const rest = (usual: number) => Math.max(0, Math.round(usual * share) - spentAlready);
      const income = Math.max(0, extraMid - earnedAlready);
      totalsSoFar.low += known + income - rest(spentHigh);
      totalsSoFar.mid += known + income - rest(spentMid);
      totalsSoFar.high += known + income - rest(spentLow);
      forecast.push({ month, partial: n === 0, lowCents: totalsSoFar.low, expectedCents: totalsSoFar.mid, highCents: totalsSoFar.high });
    }
  }
  // quanto a mediana teria errado o gasto variável em cada mês que já passou
  const misses = months.slice(MIN_MONTHS).map((m, i) =>
    Math.abs(variable(m, 'expense') - median(months.slice(Math.max(0, i + MIN_MONTHS - 6), i + MIN_MONTHS).map((x) => variable(x, 'expense')))),
  );
  const typicalErrorCents = misses.length ? Math.round(misses.reduce((a, b) => a + b, 0) / misses.length) : null;

  // ---- riscos e oportunidades
  const alerts: Alert[] = [];
  const risk = (severity: Alert['severity'], title: string, detail: string) => alerts.push({ kind: 'risk', severity, title, detail });
  const chance = (title: string, detail: string) => alerts.push({ kind: 'opportunity', severity: 'low', title, detail });
  const monthName = (m: string) => `${m.slice(5)}/${m.slice(0, 4)}`;

  const negative = forecast.find((f) => f.lowCents < 0);
  if (negative) {
    risk(negative.expectedCents < 0 ? 'high' : 'medium', `Saldo pode ficar negativo em ${monthName(negative.month)}`,
      `No cenário de gasto alto faltariam ${formatBRL(-negative.lowCents)}.`);
  }
  if (overdue.length) {
    risk('high', plural(overdue.length, 'conta vencida', 'contas vencidas'),
      `${formatBRL(overdue.reduce((s, e) => s + e.amountCents, 0))} sem pagamento marcado.`);
  }
  if (charges.length) {
    risk('high', 'Juros ou multa nos últimos 12 meses', `${plural(charges.length, 'cobrança', 'cobranças')}, ${formatBRL(charges.reduce((s, e) => s + e.amountCents, 0))} no total.`);
  }
  if (unconfirmed.length) {
    risk('medium', plural(unconfirmed.length, 'conta prevista sem baixa', 'contas previstas sem baixa'),
      `${formatBRL(unconfirmed.reduce((s, e) => s + e.amountCents, 0))} em conta conectada. Concilie com o extrato ou marque como pagas; não pesa no score.`);
  }
  for (const late of plan.lateInvoices) {
    risk('medium', `${late.label}: confirme o pagamento`,
      `A fatura de ${monthName(late.month)} aparece com ${formatBRL(late.cents)} em aberto. Pode ser um pagamento ainda não identificado, por isso não pesa no score.`);
  }
  if (debtShare !== null && debtShare > DEBT_SHARE_REFERENCE) {
    risk('high', 'Parcelas acima de 30% da renda', `${percent(debtShare)} da renda já está comprometida no mês que vem.`);
  }
  if (limit && limit.share > 0.3) {
    risk(limit.share > 0.8 ? 'high' : 'medium', 'Limite dos cartões muito usado', `${percent(limit.share)} em uso (${formatBRL(limit.used)}).`);
  }
  if (enough && reserveMonths !== null && reserveMonths < 1) {
    risk('medium', 'Reserva menor que um mês de despesas', `O saldo cobre ${decimal(reserveMonths)} mês de gastos.`);
  }
  if (surplusRate !== null && surplusRate < 0) {
    risk('high', 'Os gastos passam da renda', 'Na metade dos últimos meses saiu mais do que entrou.');
  }
  const last = months.at(-1);
  if (last && months.length > MIN_MONTHS) {
    const before = months.slice(-4, -1).map((m) => new Map(breakdown(ledger, m, 'category').map((x) => [x.id, x.cents])));
    for (const slice of breakdown(ledger, last, 'category')) {
      const usual = median(before.map((m) => m.get(slice.id) ?? 0));
      if (usual > 0 && slice.cents > usual * 1.3 && slice.cents - usual > 10_000) {
        risk('low', `${slice.name} subiu`, `${formatBRL(slice.cents)} em ${monthName(last)}, contra ${formatBRL(usual)} de costume.`);
      }
    }
  }

  // parcelas que terminam nos próximos 6 meses devolvem dinheiro por mês
  const ending = projected.entries.filter(
    (e) => installment(e) && e.installmentNumber === e.installmentTotal && cashMonth(e) >= running && cashMonth(e) <= addMonths(running, 6),
  );
  if (ending.length) {
    chance('Parcelas perto do fim',
      `${plural(ending.length, 'parcelamento termina', 'parcelamentos terminam')} até ${monthName(ending.map(cashMonth).sort().at(-1)!)}, liberando ${formatBRL(ending.reduce((s, e) => s + e.amountCents, 0))} por mês.`);
  }
  const surplusCents = incomeCents - expenseCents;
  if (enough && surplusCents > 0) {
    chance('Sobra mensal', `Pela média recente sobram cerca de ${formatBRL(surplusCents)} por mês.`);
    const gap = 3 * expenseCents - Math.max(0, balanceCents);
    if (gap > 0) {
      chance('Caminho até 3 meses de reserva', `Faltam ${formatBRL(gap)}: cerca de ${plural(Math.ceil(gap / surplusCents), 'mês', 'meses')} guardando a sobra.`);
    }
  }
  const owedCents = shares.reduce((sum, x) => sum + Math.max(0, x.openCents), 0);
  if (owedCents > 0) chance('Reembolsos a receber', `${formatBRL(owedCents)} que outras pessoas devem a você.`);
  if (fixedCents > 0) chance('Contas fixas para revisar', `${formatBRL(fixedCents)} saem todo mês; vale conferir o que ainda faz sentido.`);

  const order = { high: 0, medium: 1, low: 2 };
  alerts.sort((a, b) => order[a.severity] - order[b.severity]);

  return {
    today,
    score,
    band: score === null ? null : bandOf(score),
    /** parte do peso total que tinha dados */
    coverage: combined.coverage,
    months: months.length,
    factors,
    capacity: {
      incomeCents,
      expenseCents,
      debtCents,
      fixedCents,
      debtShare,
      /** parcela nova que ainda cabe na referência dos bancos */
      roomCents: incomeCents > 0 ? Math.max(0, Math.round(incomeCents * DEBT_SHARE_REFERENCE) - debtCents) : null,
    },
    forecast,
    typicalErrorCents,
    alerts,
  };
}

export type Report = Awaited<ReturnType<typeof loadReport>>;

const SYSTEM = `Você é um consultor financeiro pessoal brasileiro. Recebe um diagnóstico já calculado.
Explique a situação e o que fazer primeiro, em linguagem simples. Não calcule nem mude o score, não invente números,
não recomende empréstimo, cartão ou investimento específico, e não diga que isto é o score de um banco ou birô.
Responda só com JSON: {"resumo": "até 4 frases", "acoes": ["ação concreta e curta"]}. No máximo 4 ações.`;

/** Só números e rótulos do app: sem descrições, nomes de cartões, categorias ou pessoas. */
export function reportForAi(report: Report): string {
  const { capacity } = report;
  return JSON.stringify({
    score: report.score,
    faixa: report.band?.label,
    fatores: report.factors.map((f) => ({ nome: f.label, nota: f.score, situacao: f.value })),
    renda: formatBRL(capacity.incomeCents),
    despesa: formatBRL(capacity.expenseCents),
    parcelas: formatBRL(capacity.debtCents),
    contasFixas: formatBRL(capacity.fixedCents),
    previsao: report.forecast.map((f) => ({ mes: f.month, saldo: formatBRL(f.expectedCents), pior: formatBRL(f.lowCents) })),
  });
}

export async function analyzeReport(report: Report, chat: Chat): Promise<{ summary: string; actions: string[] }> {
  if (report.score === null) throw new Error('Ainda não há histórico suficiente para analisar');
  const json = (await chat(SYSTEM, reportForAi(report))).match(/\{[\s\S]*\}/)?.[0];
  if (!json) throw new Error('A IA não devolveu uma análise');
  const reply = JSON.parse(json) as { resumo?: unknown; acoes?: unknown };
  return {
    summary: String(reply.resumo ?? '').slice(0, 900),
    actions: (Array.isArray(reply.acoes) ? reply.acoes : []).slice(0, 4).map((a) => String(a).slice(0, 200)),
  };
}
