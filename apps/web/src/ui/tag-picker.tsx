'use client';

import { useState } from 'react';
import { Plus, Tag, X } from 'lucide-react';

const plain = (s: string) => s.normalize('NFD').replace(/\p{Diacritic}/gu, '').trim().toLowerCase();

/** Tags escolhidas em pílulas; digitar filtra as que existem e oferece criar a que falta. */
export function TagPicker({ tags, initial }: { tags: { id: number; name: string }[]; initial: number[] }) {
  const [chosen, setChosen] = useState<number[]>(initial);
  // criadas só ao salvar: desistir do lançamento não deixa tag sobrando
  const [fresh, setFresh] = useState<string[]>([]);
  const [query, setQuery] = useState('');
  const typed = query.trim();
  const others = tags.filter((t) => !chosen.includes(t.id) && plain(t.name).includes(plain(query)));
  const known = [...tags.map((t) => t.name), ...fresh].some((name) => plain(name) === plain(typed));

  const pick = (id: number) => {
    setChosen((all) => (all.includes(id) ? all : [...all, id]));
    setQuery('');
  };
  const create = () => {
    setFresh((all) => [...all, typed]);
    setQuery('');
  };
  const confirm = () => {
    if (!typed) return;
    const same = tags.find((t) => plain(t.name) === plain(typed));
    if (same) pick(same.id);
    else if (!known) create();
  };
  const pill = (key: string | number, name: string, remove: () => void) => (
    <span key={key} className="flex items-center gap-2 rounded-full border border-accent bg-accent-soft py-1.5 pr-2 pl-3 text-sm">
      <Tag size={14} className="shrink-0 text-good" />
      {name}
      <button type="button" aria-label={`Tirar a tag ${name}`} className="cursor-pointer text-muted hover:text-ink" onClick={remove}>
        <X size={14} />
      </button>
    </span>
  );

  return (
    <div className="flex flex-col gap-3">
      {chosen.map((id) => (
        <input key={id} type="hidden" name="tag" value={id} />
      ))}
      {fresh.map((name) => (
        <input key={name} type="hidden" name="newTag" value={name} />
      ))}
      {chosen.length + fresh.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {tags.filter((t) => chosen.includes(t.id)).map((t) => pill(t.id, t.name, () => setChosen(chosen.filter((x) => x !== t.id))))}
          {fresh.map((name) => pill(name, name, () => setFresh(fresh.filter((x) => x !== name))))}
        </div>
      )}
      <input
        aria-label="Buscar ou criar tag"
        className="field !h-10"
        placeholder="Buscar ou criar tag"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        onKeyDown={(e) => {
          if (e.key !== 'Enter' || !typed) return;
          e.preventDefault();
          confirm();
        }}
      />
      <div className="flex flex-wrap gap-2">
        {others.map((t) => (
          <button key={t.id} type="button" onClick={() => pick(t.id)} className="btn !rounded-full !py-1 text-xs text-muted">
            {t.name}
            <Plus size={13} />
          </button>
        ))}
        {typed && !known && (
          <button type="button" onClick={create} className="btn !rounded-full !py-1 text-xs text-good">
            <Plus size={13} />
            Criar “{typed}”
          </button>
        )}
      </div>
    </div>
  );
}
