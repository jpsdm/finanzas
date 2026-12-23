import { Check, Plus, Search } from 'lucide-react-native';
import { useState, type ReactNode } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { findOrCreateCategory, categoryNamer, usableCategories } from '@finanzas/core/features/categories';
import { CategoryIcon } from './category-icon';
import type { Data } from './ledger';
import { color } from './theme';
import { BankBadge, text } from './ui';

export type Option = { id: number; name: string; icon?: ReactNode };

const plain = (v: string) => v.normalize('NFD').replace(/\p{Diacritic}/gu, '').trim().toLowerCase();

/** Lista com busca; com `onCreate`, o que não existe pode ser criado pelo nome. */
export function OptionList({ options, selected, onPick, onCreate, placeholder = 'Buscar' }: {
  options: Option[];
  selected: number[];
  onPick: (id: number) => void;
  onCreate?: (name: string) => void;
  placeholder?: string;
}) {
  const [query, setQuery] = useState('');
  const wanted = plain(query);
  const shown = options.filter((o) => plain(o.name).includes(wanted));
  return (
    <View style={{ flexShrink: 1, gap: 8 }}>
      <View style={styles.search}>
        <Search size={18} color={color.muted} />
        <TextInput accessibilityLabel="Buscar na lista" style={styles.input} placeholder={placeholder} placeholderTextColor={color.muted} value={query} onChangeText={setQuery} />
      </View>
      <ScrollView nestedScrollEnabled keyboardShouldPersistTaps="handled" style={{ flexShrink: 1 }}>
        {onCreate && wanted.length > 0 && !options.some((o) => plain(o.name) === wanted) && (
          <Pressable
            accessibilityLabel={`Criar ${query.trim()}`}
            style={styles.option}
            onPress={() => {
              onCreate(query.trim());
              setQuery('');
            }}
          >
            <View style={styles.plus}>
              <Plus size={18} color={color.good} />
            </View>
            <Text style={[text.body, { color: color.good }]}>Criar “{query.trim()}”</Text>
          </Pressable>
        )}
        {shown.map((o) => (
          <Pressable key={o.id} style={styles.option} onPress={() => onPick(o.id)}>
            {o.icon}
            <Text style={[text.body, { flex: 1 }]}>{o.name}</Text>
            {selected.includes(o.id) && <Check size={18} color={color.good} />}
          </Pressable>
        ))}
        {!shown.length && !onCreate && <Text style={text.muted}>Nada encontrado.</Text>}
      </ScrollView>
    </View>
  );
}

export const accountOptions = (data: Data, kind?: 'account' | 'card', keep?: number): Option[] =>
  data.ledger.accounts
    .filter((a) => (!a.archived || a.id === keep) && (!kind || a.kind === kind))
    .map((a) => ({ id: a.id, name: a.name, icon: <BankBadge {...data.logo(a)} size={34} square={a.kind === 'card'} /> }));

export const categoryOptions = (data: Data, type: 'expense' | 'income'): Option[] => {
  const name = categoryNamer(data.ledger.categories);
  return usableCategories(data.ledger.categories)
    .filter((c) => c.type === type)
    .map((c) => ({ id: c.id, name: name(c), icon: <CategoryIcon name={c.name} icon={c.icon} color={c.color} /> }))
    .sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
};

export function CategoryList({ data, type, selected, onPick }: { data: Data; type: 'expense' | 'income'; selected: number; onPick: (id: number, name?: string) => void }) {
  return (
    <OptionList
      placeholder="Buscar categoria"
      options={[{ id: 0, name: 'Sem categoria', icon: <CategoryIcon /> }, ...categoryOptions(data, type)]}
      selected={[selected]}
      onPick={(id) => onPick(id)}
      onCreate={(name) => void findOrCreateCategory(data.db, name, type).then((id) => onPick(id, name))}
    />
  );
}

const styles = StyleSheet.create({
  search: { flexDirection: 'row', alignItems: 'center', gap: 10, borderWidth: 1, borderColor: color.line, borderRadius: 12, paddingHorizontal: 12 },
  input: { flex: 1, color: color.ink, fontSize: 15, paddingVertical: 11 },
  option: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingVertical: 11 },
  plus: { width: 34, height: 34, borderRadius: 17, backgroundColor: color.accentSoft, alignItems: 'center', justifyContent: 'center' },
});
