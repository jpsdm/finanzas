import Link from 'next/link';
import { Download, Trash2, Upload } from 'lucide-react';
import QRCode from 'qrcode';
import { headers } from 'next/headers';
import { doDisablePairing, doEnablePairing, doMcp, doResetAccount, doRestoreBackup, doSetAiSetting } from '@/app/actions';
import { storage } from '@/features/backup';
import { formatBytes } from '@finanzas/core/features/maintenance';
import { mcpToken } from '@/features/mcp-access';
import { AgentAccess } from '@/ui/agents';
import { pairingCode } from '@finanzas/core/sync/protocol';
import { pairingStatus } from '@/features/sync-server';
import { chatFromEnv } from '@finanzas/core/ai/client';
import { getDb } from '@/db/client';
import { aiSettings, type AiFeature } from '@finanzas/core/features/settings';
import type { Search } from '@/features/view';
import { Devices } from '@/ui/devices';
import { ActionButton, Dialog, Form } from '@/ui/forms';
import { Page, PageHead } from '@/ui/parts';

const TABS = [
  ['assistentes', 'Assistentes'],
  ['dados', 'Dados e backup'],
  ['celular', 'Celular'],
  ['agentes', 'Agentes (MCP)'],
] as const;

const FEATURES: [AiFeature, string, string][] = [
  ['categorize', 'Categorização automática com IA', 'Ao sincronizar, a IA categoriza o que o seu histórico não resolve. Desligada, só o histórico é usado.'],
  ['suggest', 'Sugestão de categoria com IA', 'Ao digitar um lançamento novo. Desligada, a sugestão vem só do que você já registrou.'],
  ['budget', 'Sugestão de limites com IA', 'O botão “Sugerir com IA” em Limite de gastos. Envia só nomes e totais por categoria, renda e meta.'],
  ['health', 'Análise do score com IA', 'O botão “Analisar com IA” em Score e riscos. Envia só notas, totais e a previsão, sem descrições, nomes ou categorias.'],
];

export default async function SettingsPage({ searchParams }: { searchParams: Search }) {
  const { aba } = await searchParams;
  const tab = TABS.find(([id]) => id === aba)?.[0] ?? 'assistentes';
  const phone = tab === 'celular' ? await pairingStatus() : null;
  const token = tab === 'agentes' ? await mcpToken() : null;
  // o endereço que você está usando agora; a rota só aceita o próprio computador
  const address = `http://${(await headers()).get('host') ?? '127.0.0.1:3210'}/api/mcp`;
  const qr = phone?.key ? await QRCode.toString(pairingCode({ host: phone.host, port: phone.port, key: phone.key }), { type: 'svg', margin: 2 }) : null;
  const settings = await aiSettings(await getDb());
  const usage = tab === 'dados' ? await storage(await getDb()) : null;
  const model = chatFromEnv() ? process.env.AI_MODEL : null;

  return (
    <Page>
      <PageHead title="Configurações">
        <span />
        <span />
      </PageHead>
      <div className="px-6 py-6">
        <div role="tablist" className="mb-6 flex gap-6 border-b border-line text-sm font-medium">
          {TABS.map(([id, label]) => (
            <Link
              key={id}
              role="tab"
              aria-selected={tab === id}
              href={`/configuracoes?aba=${id}`}
              className={`-mb-px border-b-2 pb-2.5 ${tab === id ? 'border-good text-good' : 'border-transparent text-muted hover:text-ink'}`}
            >
              {label}
            </Link>
          ))}
        </div>

        {phone ? (
          <div className="flex flex-col gap-5 text-sm">
            {qr ? (
              <div className="mx-auto flex w-full max-w-md flex-col items-center gap-4 text-center">
                {/* o QR carrega a chave: quem o fotografar na sua rede sincroniza com o seu app */}
                <div className="w-64 overflow-hidden rounded-xl bg-white" dangerouslySetInnerHTML={{ __html: qr }} />
                <p className="text-muted">
                  No app do celular, abra <strong className="text-ink">Sincronizar</strong> e leia o código. O computador precisa estar com o
                  finanzas aberto, na mesma rede Wi-Fi.
                </p>
                <p className={phone.listening ? 'text-xs text-muted' : 'text-bad'}>{phone.error ?? `Aguardando na porta ${phone.port}.`}</p>
                <Devices phones={phone.phones} />
                <ActionButton action={doDisablePairing} fields={{}} confirm="Todos os aparelhos deixam de sincronizar até lerem um código novo." confirmLabel="Desligar" className="btn-link">
                  Desligar a sincronização
                </ActionButton>
              </div>
            ) : (
              <Form action={doEnablePairing} className="mx-auto flex w-full max-w-md flex-col items-center gap-4 text-center">
                <label className="label w-64">
                  IP deste computador na rede
                  <input name="host" required defaultValue={phone.host} list="addresses" className="field" />
                </label>
                <datalist id="addresses">
                  {phone.addresses.map((address) => (
                    <option key={address} value={address} />
                  ))}
                </datalist>
                <p className="text-muted">
                  Ao ligar, a porta {phone.port} passa a aceitar conexões da rede local, só para sincronizar e só com a chave do código. No
                  Docker, informe o IP do computador, não o do contêiner.
                </p>
                <button className="btn-primary">Ligar sincronização</button>
              </Form>
            )}
          </div>
        ) : tab === 'agentes' ? (
          <div className="flex max-w-2xl flex-col gap-5 text-sm">
            <p className="text-muted">
              Um agente rodando neste computador pode listar lançamentos e métricas, lançar despesas e receitas, dividir e criar tags e
              categorias. Quem tiver o token lê e altera os seus dados.
            </p>
            {token ? (
              <>
                <AgentAccess url={address} token={token} />
                <div className="flex flex-wrap gap-5">
                  <ActionButton action={doMcp} fields={{ on: '1' }} confirm="Os agentes configurados com o token atual deixam de funcionar." confirmLabel="Gerar outro">
                    Gerar outro token
                  </ActionButton>
                  <ActionButton action={doMcp} fields={{ on: '0' }} confirm="Nenhum agente consegue mais acessar o finanzas." confirmLabel="Desligar">
                    Desligar o servidor MCP
                  </ActionButton>
                </div>
              </>
            ) : (
              <ActionButton action={doMcp} fields={{ on: '1' }} className="btn-primary self-start">
                Ligar o servidor MCP
              </ActionButton>
            )}
          </div>
        ) : tab === 'assistentes' ? (
          <div className="max-w-2xl">
            <p className="mb-5 text-sm text-muted">
              {model ? (
                <>Modelo configurado: <strong className="text-ink">{model}</strong>.</>
              ) : (
                'Nenhum modelo configurado. Preencha AI_MODEL e AI_API_KEY nas variáveis de ambiente para usar a IA.'
              )}
            </p>
            {FEATURES.map(([feature, label, description]) => (
              <div key={feature} className="flex items-center gap-4 border-b border-line py-4 last:border-0">
                <div className="flex-1">
                  <p className="text-sm font-medium">{label}</p>
                  <p className="text-xs text-muted">{description}</p>
                </div>
                <ActionButton
                  action={doSetAiSetting}
                  fields={{ feature, on: settings[feature] ? '0' : '1' }}
                  title={`${settings[feature] ? 'Desligar' : 'Ligar'}: ${label}`}
                  className={`flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full p-0.5 transition-colors ${settings[feature] ? 'justify-end bg-good' : 'justify-start bg-raised'}`}
                >
                  <span className="size-5 rounded-full bg-white" />
                </ActionButton>
              </div>
            ))}
          </div>
        ) : (
          <div className="flex max-w-2xl flex-col gap-6 text-sm">
            <section>
              <h2 className="font-semibold">Exportar</h2>
              <p className="mb-3 text-muted">
                Baixa uma cópia de todos os seus dados. O arquivo <strong>não é criptografado</strong>: guarde em lugar seguro. As chaves
                de API não vão junto.
              </p>
              <a href="/api/backup" download className="btn inline-flex items-center gap-2">
                <Download size={16} /> Baixar backup
              </a>
            </section>
            <section>
              <h2 className="font-semibold">Importar</h2>
              <p className="mb-3 text-muted">Substitui todos os dados atuais pelos do arquivo.</p>
              <Dialog
                title="Importar backup"
                className="btn"
                label={
                  <>
                    <Upload size={16} /> Importar backup
                  </>
                }
              >
                <Form action={doRestoreBackup} className="flex flex-col gap-4 text-sm">
                  <label className="label">
                    Arquivo .db exportado pelo finanzas
                    <input name="file" type="file" accept=".db" required className="field" />
                  </label>
                  <p className="text-muted">
                    Tudo o que está no app agora será substituído. Antes disso, uma cópia é salva na pasta de dados.
                  </p>
                  <label className="flex items-center gap-2">
                    <input type="checkbox" required className="size-4 accent-accent" /> Quero substituir meus dados
                  </label>
                  <button className="btn-primary !bg-bad">Importar</button>
                </Form>
              </Dialog>
            </section>
            {usage && (
              <section>
                <h2 className="font-semibold">Armazenamento</h2>
                <p className="mb-3 text-muted">
                  O banco de dados ocupa <strong className="text-ink">{formatBytes(usage.totalBytes)}</strong>.
                  {usage.estimated && ' O tamanho por tipo é aproximado.'}
                </p>
                <table className="w-full">
                  <tbody>
                    {usage.groups.map((g) => (
                      <tr key={g.label} className="border-b border-line/50">
                        <td className="py-2">{g.label}</td>
                        <td className="py-2 text-right tabular-nums text-muted">{g.records} {g.records === 1 ? 'registro' : 'registros'}</td>
                        <td className="w-24 py-2 text-right tabular-nums">{formatBytes(g.bytes)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {usage.lastWipe && <p className="mt-3 text-xs text-muted">Dados de antes da última limpeza: {usage.lastWipe}</p>}
                {usage.copies > 0 && (
                  <p className="mt-3 text-xs text-muted">
                    Há {usage.copies} {usage.copies === 1 ? 'cópia de segurança' : 'cópias de segurança'} ({formatBytes(usage.copiesBytes)}) em {usage.folder}.
                  </p>
                )}
              </section>
            )}
            <section className="rounded-2xl border border-bad/40 p-4">
              <h2 className="font-semibold">Limpar conta</h2>
              <p className="mb-3 text-muted">Apaga tudo e deixa o app como na primeira vez.</p>
              <Dialog
                title="Limpar conta"
                className="btn"
                label={
                  <>
                    <Trash2 size={16} /> Limpar conta
                  </>
                }
              >
                <Form action={doResetAccount} className="flex flex-col gap-4 text-sm">
                  <p className="text-muted">
                    Lançamentos, contas, cartões, categorias, tags, bancos conectados e preferências são apagados. As categorias
                    iniciais voltam.
                  </p>
                  <p className="text-muted">
                    Os celulares são despareados e continuam com os dados deles.{' '}
                    <strong className="text-ink">Se parear de novo, o celular fica igual ao computador, ou seja, vazio.</strong> Para
                    não perder, exporte o backup no celular ou importe aqui a cópia de antes. O token dos agentes deixa de valer. As
                    chaves do .env.local continuam.
                  </p>
                  <p className="text-muted">Antes de apagar, uma cópia é salva na pasta de dados.</p>
                  <label className="flex items-center gap-2">
                    <input type="checkbox" required className="size-4 accent-accent" /> Quero apagar tudo
                  </label>
                  <button className="btn-primary !bg-bad">Apagar tudo</button>
                </Form>
              </Dialog>
            </section>
          </div>
        )}
      </div>
    </Page>
  );
}
