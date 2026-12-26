import { formatBRL } from '@finanzas/core/domain/money';
import { BANDS, SERASA_FACTORS, SERASA_SOURCE } from '@finanzas/core/domain/score';
import { aiSettings } from '@finanzas/core/features/settings';
import { loadReport, MIN_MONTHS, type ForecastMonth } from '@finanzas/core/features/risk';
import { monthLabel } from '@finanzas/core/domain/dates';
import { getView, type Search } from '@/features/view';
import { Bar, Empty, Page, PageHead, Panel } from '@/ui/parts';
import { ScoreAdvisor } from '@/ui/score-advisor';

const TONE = { good: '#43b466', warn: '#f59337', bad: '#df535e' };
const toneOf = (score: number) => (score >= 70 ? TONE.good : score >= 50 ? TONE.warn : TONE.bad);

function ForecastRow({ f }: { f: ForecastMonth }) {
  const money = (cents: number) => <span className={`money ${cents < 0 ? 'text-bad' : ''}`}>{formatBRL(cents)}</span>;
  return (
    <tr className="border-t border-line">
      <td className="py-2">{f.partial ? 'Fim deste mês' : monthLabel(f.month).replace(' de ', ' ')}</td>
      <td className="text-right">{money(f.lowCents)}</td>
      <td className="text-right font-semibold">{money(f.expectedCents)}</td>
      <td className="text-right">{money(f.highCents)}</td>
    </tr>
  );
}

export default async function ScorePage({ searchParams }: { searchParams: Search }) {
  const { db, ledger, today } = await getView(searchParams);
  const report = await loadReport(db, ledger, today);
  const { capacity, band } = report;
  const lines: [string, string][] = [
    ['Renda mensal', formatBRL(capacity.incomeCents)],
    ['Despesa mensal', formatBRL(capacity.expenseCents)],
    ['Parcelas e empréstimos no mês que vem', formatBRL(capacity.debtCents)],
    ['Contas fixas no mês que vem', formatBRL(capacity.fixedCents)],
    ['Parcela nova que ainda cabe (até 30% da renda)', capacity.roomCents === null ? 'sem renda registrada' : formatBRL(capacity.roomCents)],
  ];
  const risks = report.alerts.filter((a) => a.kind === 'risk');
  const chances = report.alerts.filter((a) => a.kind === 'opportunity');

  return (
    <Page>
      <PageHead title="Score e riscos">
        <span />
        <span />
      </PageHead>
      {/* duas colunas independentes: um card alto não abre buraco no vizinho */}
      <div className="grid items-start gap-3.5 px-6 py-6 lg:grid-cols-2">
        <div className="flex min-w-0 flex-col gap-3.5">
          <Panel title="Seu score">
            {report.score === null ? (
              <p className="text-sm text-muted">
                Ainda sem dados suficientes: são precisos {MIN_MONTHS} meses inteiros de histórico (há {report.months}) e alguma renda
                registrada. O primeiro mês não conta.
              </p>
            ) : (
              <>
                <p className="money text-5xl font-bold" style={{ color: TONE[band!.tone] }}>
                  {report.score}
                  <span className="ml-2 text-base font-medium text-muted">de 1000 · {band!.label}</span>
                </p>
                <div className="mt-4">
                  <Bar value={report.score} max={1000} color={TONE[band!.tone]} height={14} />
                </div>
                <p className="mt-3 text-xs text-muted">
                  Faixas: {BANDS.map((b) => `${b.label} a partir de ${b.from}`).join(', ')}. Calculado com {Math.round(report.coverage * 100)}%
                  dos fatores e {report.months} meses de histórico.
                </p>
              </>
            )}
            <p className="mt-3 text-xs text-muted">
              É uma estimativa deste app, feita com os seus registros. Não é o seu score na Serasa nem a análise de um banco.
            </p>
          </Panel>

          <Panel title="O que compõe">
            {report.factors.map((f) => (
              <div key={f.id} className="border-b border-line py-3 text-sm last:border-0">
                <div className="mb-1.5 flex justify-between gap-3">
                  <span className="font-medium">
                    {f.label} <span className="text-xs text-muted">peso {f.weight}</span>
                  </span>
                  <span className="text-muted">{f.score === null ? 'sem dados' : `${f.score}/100`}</span>
                </div>
                <Bar value={f.score ?? 0} max={100} color={toneOf(f.score ?? 0)} />
                <p className="mt-1.5 text-xs text-muted">
                  <span className="money">{f.value}</span>
                  {f.score !== null && f.score < 100 && `. ${f.tip}`}
                </p>
              </div>
            ))}
          </Panel>

          <Panel title="Capacidade de crédito">
            {lines.map(([label, value]) => (
              <div key={label} className="flex justify-between gap-3 border-b border-line py-2.5 text-sm last:border-0">
                <span className="text-muted">{label}</span>
                <span className="money whitespace-nowrap font-semibold">{value}</span>
              </div>
            ))}
            <p className="mt-3 text-xs text-muted">Os 30% são uma prática comum dos bancos, não uma regra do Banco Central.</p>
          </Panel>

          {report.score !== null && (await aiSettings(db)).health && (
            <Panel title="Leitura da IA">
              <ScoreAdvisor />
            </Panel>
          )}
        </div>
        <div className="flex min-w-0 flex-col gap-3.5">
          {(
            [
              ['Riscos', risks, 'Nenhum risco encontrado nos seus registros.'],
              ['Oportunidades', chances, 'Nada a destacar por enquanto.'],
            ] as const
          ).map(([title, list, empty]) => (
            <Panel key={title} title={title}>
              {list.length === 0 && <Empty>{empty}</Empty>}
              {list.map((a) => (
                <div key={a.title + a.detail} className="flex gap-3 border-b border-line py-2.5 text-sm last:border-0">
                  <span
                    className="mt-1.5 size-2 shrink-0 rounded-full"
                    style={{ background: a.kind === 'opportunity' ? TONE.good : a.severity === 'high' ? TONE.bad : TONE.warn }}
                  />
                  <div>
                    <p className="font-medium">{a.title}</p>
                    <p className="money text-xs text-muted">{a.detail}</p>
                  </div>
                </div>
              ))}
            </Panel>
          ))}

          <Panel title="Previsão do saldo das contas">
            {report.forecast.length === 0 ? (
              <Empty>Aparece quando houver histórico suficiente.</Empty>
            ) : (
              <>
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead className="text-xs text-muted">
                      <tr>
                        <th className="pb-2 text-left font-medium">Mês</th>
                        <th className="pb-2 text-right font-medium">Gastando mais</th>
                        <th className="pb-2 text-right font-medium">Provável</th>
                        <th className="pb-2 text-right font-medium">Gastando menos</th>
                      </tr>
                    </thead>
                    <tbody>
                      {report.forecast.map((f) => (
                        <ForecastRow key={f.month} f={f} />
                      ))}
                    </tbody>
                  </table>
                </div>
                <p className="mt-3 text-xs text-muted">
                  Soma o que já está marcado (contas fixas, parcelas, faturas) ao seu gasto variável de costume.
                  {report.typicalErrorCents !== null && ` Nos meses passados esse gasto errou em média ${formatBRL(report.typicalErrorCents)} por mês.`}
                </p>
              </>
            )}
          </Panel>

          <Panel title="Comparado com a Serasa">
            {SERASA_FACTORS.map((f) => (
              <div key={f.label} className="flex justify-between gap-3 border-b border-line py-2.5 text-sm last:border-0">
                <div>
                  <p className="font-medium">
                    {f.label} <span className="text-xs text-muted">{f.weight}%</span>
                  </p>
                  <p className="text-xs text-muted">{f.note}</p>
                </div>
                <span className="whitespace-nowrap text-xs text-muted">app vê: {f.seen}</span>
              </div>
            ))}
            <p className="mt-3 text-xs text-muted">
              Fatores e pesos publicados pela{' '}
              <a className="underline" href={SERASA_SOURCE} target="_blank" rel="noreferrer">
                Serasa
              </a>{' '}
              (atualização de maio de 2025). Para o seu score oficial, consulte o app deles.
            </p>
          </Panel>
        </div>
      </div>
    </Page>
  );
}
