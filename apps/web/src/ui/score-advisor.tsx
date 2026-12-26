'use client';

import { useState, useTransition } from 'react';
import { Sparkles } from 'lucide-react';
import { analyzeScore } from '@/app/actions';

type Analysis = { summary: string; actions: string[] };

export function ScoreAdvisor() {
  const [analysis, setAnalysis] = useState<Analysis>();
  const [error, setError] = useState('');
  const [pending, start] = useTransition();
  const run = () =>
    start(async () => {
      setError('');
      const result = await analyzeScore();
      if (result.analysis) setAnalysis(result.analysis);
      else setError(result.error ?? 'Não foi possível analisar');
    });
  return (
    <div className="flex flex-col items-start gap-3 text-sm">
      <button type="button" className="btn" disabled={pending} onClick={run}>
        <Sparkles size={16} /> {pending ? 'Analisando…' : 'Analisar com IA'}
      </button>
      <p className="text-xs text-muted">A IA recebe as notas, os totais e a previsão. Ela só explica: não calcula nem muda o score.</p>
      {error && <p className="text-bad">{error}</p>}
      {analysis && (
        <>
          <p>{analysis.summary}</p>
          <ul className="list-disc space-y-1 pl-5">
            {analysis.actions.map((a) => (
              <li key={a}>{a}</li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}
