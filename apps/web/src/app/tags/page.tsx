import Link from 'next/link';
import { Tag, X } from 'lucide-react';
import { removeTag, saveTag } from '@/app/actions';
import { getView } from '@/features/view';
import { ActionButton, Form } from '@/ui/forms';
import { Empty, Page, PageHead } from '@/ui/parts';

export default async function Tags() {
  const { ledger } = await getView();
  return (
    <Page>
      <PageHead title="Tags">
        <Form action={saveTag} className="flex flex-wrap gap-2">
          <input name="name" className="field !h-10 !w-48" placeholder="Nova tag" required />
          <button className="btn-soft">Adicionar</button>
        </Form>
      </PageHead>
      <div className="flex flex-wrap gap-2 p-6">
        {ledger.tags.map((t) => (
          <span key={t.id} className="btn">
            <Tag size={14} className="text-muted" />
            <Link href={`/lancamentos?tag=${t.id}`}>{t.name}</Link>
            <ActionButton action={removeTag} fields={{ id: t.id }} title="Excluir tag" confirm={`Excluir a tag “${t.name}”? Os lançamentos continuam.`} className="flex cursor-pointer items-center text-muted hover:text-ink">
              <X size={14} />
            </ActionButton>
          </span>
        ))}
        {!ledger.tags.length && <Empty>Nenhuma tag.</Empty>}
      </div>
    </Page>
  );
}
