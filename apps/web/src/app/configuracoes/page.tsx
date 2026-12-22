import Link from 'next/link';
import { Download, Upload } from 'lucide-react';
import { doRestoreBackup, doSetAiSetting } from '@/app/actions';
import { chatFromEnv } from '@finanzas/core/ai/client';
import { getDb } from '@/db/client';
import { aiSettings, type AiFeature } from '@finanzas/core/features/settings';
import type { Search } from '@/features/view';
import { ActionButton, Dialog, Form } from '@/ui/forms';
import { Page, PageHead } from '@/ui/parts';

const TABS = [
  ['assistentes', 'Assistentes'],
  ['dados', 'Dados e backup'],
] as const;

const FEATURES: [AiFeature, string, string][] = [
  ['categorize', 'Categorização automática com IA', 'Ao sincronizar, a IA categoriza o que o seu histórico não resolve. Desligada, só o histórico é usado.'],
  ['suggest', 'Sugestão de categoria com IA', 'Ao digitar um lançamento novo. Desligada, a sugestão vem só do que você já registrou.'],
  ['budget', 'Sugestão de limites com IA', 'O botão “Sugerir com IA” em Limite de gastos. Envia só nomes e totais por categoria, renda e meta.'],
];

export default async function SettingsPage({ searchParams }: { searchParams: Search }) {
  const tab = (await searchParams).aba === 'dados' ? 'dados' : 'assistentes';
  const settings = await aiSettings(await getDb());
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

        {tab === 'assistentes' ? (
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
          </div>
        )}
      </div>
    </Page>
  );
}
