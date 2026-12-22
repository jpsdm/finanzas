import Constants from 'expo-constants';
import { router, type Href } from 'expo-router';
import { ChevronRight, CreditCard, Landmark, RefreshCw, Shapes, Tag, type LucideIcon } from 'lucide-react-native';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { color } from '../../src/theme';
import { Card, Header, text } from '../../src/ui';

const ITEMS: [string, LucideIcon, Href][] = [
  ['Contas', Landmark, '/cadastros/contas'],
  ['Cartões de crédito', CreditCard, '/cadastros/cartoes'],
  ['Categorias', Shapes, '/cadastros/categorias'],
  ['Tags', Tag, '/cadastros/tags'],
  ['Sincronizar com o computador', RefreshCw, '/sincronizar'],
];

export default function More() {
  return (
    <View style={{ flex: 1 }}>
      <Header title="Mais" />
      <ScrollView contentContainerStyle={{ padding: 14, gap: 14 }}>
        <Card style={{ gap: 0 }}>
          <Text style={[text.title, { paddingBottom: 8 }]}>Configure</Text>
          {ITEMS.map(([label, Icon, href], i) => (
            <Pressable key={label} accessibilityLabel={label} style={[styles.item, i > 0 && styles.rule]} onPress={() => router.push(href)}>
              <Icon color={color.muted} />
              <Text style={[text.body, { flex: 1 }]}>{label}</Text>
              <ChevronRight color={color.muted} size={18} />
            </Pressable>
          ))}
        </Card>
        <Text style={[text.muted, { textAlign: 'center' }]}>finanzas {Constants.expoConfig?.version}</Text>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  item: { flexDirection: 'row', alignItems: 'center', gap: 18, paddingVertical: 18 },
  rule: { borderTopWidth: 1, borderTopColor: color.line },
});
