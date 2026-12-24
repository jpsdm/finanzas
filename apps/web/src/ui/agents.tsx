'use client';

import { useState } from 'react';
import { Check, Copy } from 'lucide-react';

function Snippet({ label, text, shown }: { label: string; text: string; shown: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div>
      <div className="mb-1 flex items-center justify-between">
        <span className="text-xs text-muted">{label}</span>
        <button
          type="button"
          className="btn-link flex items-center gap-1.5"
          onClick={() => void navigator.clipboard.writeText(text).then(() => setCopied(true))}
        >
          {copied ? <Check size={13} /> : <Copy size={13} />}
          {copied ? 'Copiado' : 'Copiar'}
        </button>
      </div>
      <pre className="overflow-x-auto rounded-xl bg-inset p-3 text-xs">{shown}</pre>
    </div>
  );
}

/** Como ligar um agente local ao finanzas. O token aparece escondido; copiar leva o texto inteiro. */
export function AgentAccess({ url, token }: { url: string; token: string }) {
  const [reveal, setReveal] = useState(false);
  const command = (t: string) => `claude mcp add --transport http finanzas ${url} --header "Authorization: Bearer ${t}"`;
  const json = (t: string) => JSON.stringify({ mcpServers: { finanzas: { type: 'http', url, headers: { Authorization: `Bearer ${t}` } } } }, null, 2);
  const show = reveal ? token : '••••••••';
  return (
    <div className="flex flex-col gap-4">
      <Snippet label="Claude Code" text={command(token)} shown={command(show)} />
      <Snippet label="Outros agentes (arquivo de configuração MCP)" text={json(token)} shown={json(show)} />
      <button type="button" className="btn-link self-start" onClick={() => setReveal(!reveal)}>
        {reveal ? 'Esconder o token' : 'Mostrar o token'}
      </button>
    </div>
  );
}
