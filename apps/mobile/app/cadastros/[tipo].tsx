import { router, useLocalSearchParams } from 'expo-router';
import { Pencil, Plus } from 'lucide-react-native';
import { useState } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import { formatBRL } from '@finanzas/core/domain/money';
import { categoryNamer, usableCategories } from '@finanzas/core/features/categories';
import * as manage from '@finanzas/core/features/manage';
import { accountBalance, cardAvailable } from '@finanzas/core/features/reports';
import { CategoryIcon } from '../../src/category-icon';
import { accountForm, categoryForm, tagForm } from '../../src/forms';
import { FormScreen, type FormSpec } from '../../src/form-screen';
import { useData } from '../../src/ledger';
import { color } from '../../src/theme';
import { BankBadge, Button, Card, Header, IconButton, text } from '../../src/ui';

const TITLES: Record<string, string> = { contas: 'Contas', cartoes: 'Cartões de crédito', categorias: 'Categorias', tags: 'Tags' };

export default function Registry() {
  const { tipo } = useLocalSearchParams<{ tipo: string }>();
  const { data, reload } = useData();
  const [form, setForm] = useState<FormSpec>();
  const [archived, setArchived] = useState(false);
  const ledger = data?.ledger;
  const rows: { key: number; icon?: React.ReactNode; name: string; detail?: string; edit: () => FormSpec; open?: () => void }[] = [];

  if (data && ledger) {
    if (tipo === 'contas' || tipo === 'cartoes') {
      const kind = tipo === 'contas' ? 'account' : 'card';
      for (const a of ledger.accounts.filter((a) => a.kind === kind && a.archived === archived)) {
        const value = kind === 'account' ? accountBalance(ledger, a.id) : cardAvailable(ledger, a.id);
        rows.push({
          key: a.id,
          icon: <BankBadge {...data.logo(a)} square={kind === 'card'} />,
          name: a.name,
          detail: value === null ? undefined : `${kind === 'account' ? 'Saldo' : 'Disponível'} ${formatBRL(value)}`,
          edit: () => accountForm(data.db, kind, a),
          open: () => router.push(kind === 'card' ? { pathname: '/fatura/[id]', params: { id: a.id } } : { pathname: '/lancamentos', params: { conta: a.id } }),
        });
      }
    } else if (tipo === 'categorias') {
      const name = categoryNamer(ledger.categories);
      for (const c of usableCategories(ledger.categories.map((c) => ({ ...c, archived: c.archived !== archived }))).sort((a, b) => name(a).localeCompare(name(b), 'pt-BR'))) {
        const original = ledger.categoryById.get(c.id)!;
        rows.push({
          key: c.id,
          icon: <CategoryIcon name={c.name} icon={c.icon} color={c.color} />,
          name: name(original),
          detail: c.type === 'income' ? 'Receita' : 'Despesa',
          edit: () => categoryForm(data, original),
        });
      }
    } else {
      for (const t of ledger.tags) {
        rows.push({
          key: t.id,
          name: t.name,
          edit: () => ({
            title: t.name,
            fields: [],
            submit: 'Fechar',
            save: async () => {},
            extra: [{ title: 'Excluir tag', danger: true, confirm: t.name, run: () => manage.removeTag(data.db, t.id) }],
          }),
        });
      }
    }
  }

  return (
    <View style={{ flex: 1 }}>
      <Header
        title={TITLES[tipo] ?? ''}
        back
        right={
          data && (
            <IconButton
              label="Adicionar"
              onPress={() => setForm(tipo === 'categorias' ? categoryForm(data) : tipo === 'tags' ? tagForm(data.db) : accountForm(data.db, tipo === 'contas' ? 'account' : 'card'))}
            >
              <Plus color={color.good} />
            </IconButton>
          )
        }
      />
      <ScrollView contentContainerStyle={{ padding: 14, gap: 14 }}>
        <Card>
          {rows.map((r) => (
            <Pressable key={r.key} style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }} onPress={() => (r.open ? r.open() : setForm(r.edit()))}>
              {r.icon}
              <View style={{ flex: 1 }}>
                <Text style={text.body}>{r.name}</Text>
                {r.detail ? <Text style={text.muted}>{r.detail}</Text> : null}
              </View>
              <IconButton label={`Editar ${r.name}`} onPress={() => setForm(r.edit())}>
                <Pencil size={18} color={color.muted} />
              </IconButton>
            </Pressable>
          ))}
          {!rows.length && <Text style={text.muted}>Nada aqui ainda.</Text>}
        </Card>
        {tipo !== 'tags' && <Button title={archived ? 'Ver ativos' : 'Ver arquivados'} kind="plain" onPress={() => setArchived(!archived)} />}
      </ScrollView>
      {form && <FormScreen spec={form} onClose={() => setForm(undefined)} onDone={reload} />}
    </View>
  );
}
