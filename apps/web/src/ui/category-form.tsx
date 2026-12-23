'use client';

import { useState } from 'react';
import { saveCategory } from '@/app/actions';
import { Form } from './forms';
import { CATEGORY_ICONS, CategoryIcon, iconKey } from './icons';

const COLORS = ['#4f9cf9', '#3b5bdb', '#7c5cd6', '#d6336c', '#e03131', '#f97d5b', '#f59337', '#eab308', '#43b466', '#22c3a6', '#38bdf8', '#8c8b86'];

export function CategoryForm({
  type,
  category,
  parentId,
}: {
  type: 'expense' | 'income';
  category?: { id: number; name: string; color: string; icon: string | null; parentId: number | null };
  parentId?: number;
}) {
  const [name, setName] = useState(category?.name ?? '');
  const [color, setColor] = useState(category?.color ?? COLORS[0]!);
  const [icon, setIcon] = useState(category?.icon ?? '');
  const shown = iconKey(name, icon);
  return (
    <Form action={saveCategory} className="flex flex-col gap-4">
      {category && <input type="hidden" name="id" value={category.id} />}
      <input type="hidden" name="type" value={type} />
      <input type="hidden" name="parentId" value={category?.parentId ?? parentId ?? ''} />
      <input type="hidden" name="icon" value={icon} />
      <input type="hidden" name="color" value={color} />
      <label className="label">
        Nome
        <span className="flex items-center gap-3">
          <CategoryIcon icon={shown} color={color} size={44} />
          <input name="name" className="field" required value={name} onChange={(e) => setName(e.target.value)} />
        </span>
      </label>
      <fieldset>
        <legend className="mb-2 text-sm">Cor</legend>
        <div className="flex flex-wrap gap-2">
          {[...new Set([...COLORS, color])].map((c) => (
            <button
              key={c}
              type="button"
              aria-label={`Cor ${c}`}
              aria-pressed={c === color}
              onClick={() => setColor(c)}
              className={`size-7 cursor-pointer rounded-full ${c === color ? 'ring-2 ring-ink ring-offset-2 ring-offset-panel' : ''}`}
              style={{ background: c }}
            />
          ))}
        </div>
      </fieldset>
      <fieldset>
        <legend className="mb-2 text-sm">Ícone</legend>
        <div className="grid max-h-44 grid-cols-8 gap-1.5 overflow-y-auto p-0.5">
          {Object.entries(CATEGORY_ICONS).map(([key, Icon]) => (
            <button
              key={key}
              type="button"
              aria-label={key}
              aria-pressed={key === shown}
              onClick={() => setIcon(key)}
              className={`flex aspect-square cursor-pointer items-center justify-center rounded-lg border ${key === shown ? 'border-accent bg-accent-soft text-good' : 'border-line text-muted hover:text-ink'}`}
            >
              <Icon size={17} />
            </button>
          ))}
        </div>
      </fieldset>
      <button className="btn-primary">Salvar</button>
    </Form>
  );
}
