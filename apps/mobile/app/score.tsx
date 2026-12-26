import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { Linking, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { monthLabel, today } from '@finanzas/core/domain/dates';
import { formatBRL } from '@finanzas/core/domain/money';
import { SERASA_FACTORS, SERASA_SOURCE } from '@finanzas/core/domain/score';
import { analyzeReport, loadReport, MIN_MONTHS, type Report } from '@finanzas/core/features/risk';
import { aiSettings } from '@finanzas/core/features/settings';
import { useData } from '../src/ledger';
import { chat } from '../src/secrets';
import { color } from '../src/theme';
import { Button, Card, Header, text } from '../src/ui';

const toneOf = (score: number) => (score >= 70 ? color.good : score >= 50 ? color.warn : color.bad);

const Meter = ({ value, tone }: { value: number; tone: string }) => (
  <View style={styles.track}>
    <View style={{ width: `${Math.min(100, Math.max(0, value))}%`, height: '100%', backgroundColor: tone }} />
  </View>
);

const Line = ({ label, value, bad }: { label: string; value: string; bad?: boolean }) => (
  <View style={styles.line}>
    <Text style={[text.muted, { flex: 1 }]}>{label}</Text>
    <Text style={[text.body, bad && { color: color.bad }]}>{value}</Text>
  </View>
);

export default function Score() {
  const { data } = useData();
  const [report, setReport] = useState<Report>();
  const [aiOn, setAiOn] = useState(false);
  const [analysis, setAnalysis] = useState<{ summary: string; actions: string[] }>();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  useFocusEffect(
    useCallback(() => {
      if (!data) return;
      void loadReport(data.db, data.ledger, today()).then(setReport);
      void aiSettings(data.db).then((ai) => setAiOn(ai.health));
    }, [data]),
  );

  const analyze = async () => {
    setBusy(true);
    setError('');
    try {
      const ask = await chat();
      if (!ask) throw new Error('Informe o modelo e a chave da IA em Ajustes');
      setAnalysis(await analyzeReport(report!, ask));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const tone = report?.band ? color[report.band.tone] : color.muted;
  const capacity = report?.capacity;

  return (
    <View style={{ flex: 1 }}>
      <Header title="Score e riscos" back />
      <ScrollView contentContainerStyle={{ padding: 14, gap: 14 }}>
        {report && capacity && (
          <>
            <Card>
              {report.score === null ? (
                <Text style={text.muted}>
                  Ainda sem dados suficientes: são precisos {MIN_MONTHS} meses inteiros de histórico (há {report.months}) e alguma renda
                  registrada. O primeiro mês não conta.
                </Text>
              ) : (
                <>
                  <Text style={[styles.score, { color: tone }]}>{report.score}</Text>
                  <Text style={text.muted}>
                    de 1000 · {report.band!.label} · {Math.round(report.coverage * 100)}% dos fatores, {report.months} meses
                  </Text>
                  <Meter value={report.score / 10} tone={tone} />
                </>
              )}
              <Text style={[text.muted, styles.note]}>Estimativa deste app. Não é o seu score na Serasa nem a análise de um banco.</Text>
            </Card>

            <Card>
              <Text style={text.title}>O que compõe</Text>
              {report.factors.map((f) => (
                <View key={f.id} style={styles.block}>
                  <View style={styles.row}>
                    <Text style={[text.body, { flex: 1 }]}>{f.label}</Text>
                    <Text style={text.muted}>{f.score === null ? 'sem dados' : `${f.score}/100`}</Text>
                  </View>
                  <Meter value={f.score ?? 0} tone={toneOf(f.score ?? 0)} />
                  <Text style={text.muted}>
                    {f.value}
                    {f.score !== null && f.score < 100 ? `. ${f.tip}` : ''}
                  </Text>
                </View>
              ))}
            </Card>

            <Card>
              <Text style={text.title}>Capacidade de crédito</Text>
              <Line label="Renda mensal" value={formatBRL(capacity.incomeCents)} />
              <Line label="Despesa mensal" value={formatBRL(capacity.expenseCents)} />
              <Line label="Parcelas no mês que vem" value={formatBRL(capacity.debtCents)} />
              <Line label="Contas fixas no mês que vem" value={formatBRL(capacity.fixedCents)} />
              <Line label="Parcela nova que cabe" value={capacity.roomCents === null ? 'sem renda' : formatBRL(capacity.roomCents)} />
              <Text style={[text.muted, styles.note]}>Até 30% da renda: prática comum dos bancos, não regra do Banco Central.</Text>
            </Card>

            {report.forecast.length > 0 && (
              <Card>
                <Text style={text.title}>Previsão do saldo</Text>
                {report.forecast.map((f) => (
                  <View key={f.month} style={styles.block}>
                    <Line label={f.partial ? 'Fim deste mês' : monthLabel(f.month).replace(' de ', ' ')} value={formatBRL(f.expectedCents)} bad={f.expectedCents < 0} />
                    <Text style={text.muted}>
                      entre {formatBRL(f.lowCents)} e {formatBRL(f.highCents)}
                    </Text>
                  </View>
                ))}
                {report.typicalErrorCents !== null && (
                  <Text style={[text.muted, styles.note]}>O gasto variável costuma errar {formatBRL(report.typicalErrorCents)} por mês.</Text>
                )}
              </Card>
            )}

            {(['risk', 'opportunity'] as const).map((kind) => (
              <Card key={kind}>
                <Text style={text.title}>{kind === 'risk' ? 'Riscos' : 'Oportunidades'}</Text>
                {!report.alerts.some((a) => a.kind === kind) && (
                  <Text style={text.muted}>{kind === 'risk' ? 'Nenhum risco encontrado nos seus registros.' : 'Nada a destacar por enquanto.'}</Text>
                )}
                {report.alerts
                  .filter((a) => a.kind === kind)
                  .map((a) => (
                    <View key={a.title + a.detail} style={styles.block}>
                      <Text style={[text.body, kind === 'risk' && { color: a.severity === 'high' ? color.bad : color.warn }]}>{a.title}</Text>
                      <Text style={text.muted}>{a.detail}</Text>
                    </View>
                  ))}
              </Card>
            ))}

            {report.score !== null && aiOn && (
              <Card>
                <Text style={text.title}>Leitura da IA</Text>
                <Button title={busy ? 'Analisando…' : 'Analisar com IA'} kind="outline" disabled={busy} onPress={analyze} />
                <Text style={[text.muted, styles.note]}>A IA recebe notas, totais e a previsão. Ela só explica, não muda o score.</Text>
                {error ? <Text style={[text.muted, { color: color.bad }]}>{error}</Text> : null}
                {analysis && (
                  <View style={styles.block}>
                    <Text style={text.body}>{analysis.summary}</Text>
                    {analysis.actions.map((a) => (
                      <Text key={a} style={text.body}>
                        • {a}
                      </Text>
                    ))}
                  </View>
                )}
              </Card>
            )}

            <Card>
              <Text style={text.title}>Comparado com a Serasa</Text>
              {SERASA_FACTORS.map((f) => (
                <Line key={f.label} label={`${f.label} (${f.weight}%)`} value={`app vê: ${f.seen}`} />
              ))}
              <Pressable accessibilityRole="link" onPress={() => void Linking.openURL(SERASA_SOURCE)}>
                <Text style={[text.muted, styles.note, { textDecorationLine: 'underline' }]}>Fonte: Serasa, atualização de maio de 2025</Text>
              </Pressable>
            </Card>
          </>
        )}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  score: { fontSize: 52, fontWeight: '700' },
  track: { height: 8, borderRadius: 4, overflow: 'hidden', backgroundColor: color.line, marginVertical: 6 },
  block: { paddingTop: 10 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  line: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingTop: 10 },
  note: { paddingTop: 10 },
});
