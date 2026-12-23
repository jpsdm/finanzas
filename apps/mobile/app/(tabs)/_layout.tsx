import { Tabs } from 'expo-router';
import { ArrowRightLeft, ChartColumn, House, Menu, Target, type LucideIcon } from 'lucide-react-native';
import { color } from '../../src/theme';

const TABS: [string, string, LucideIcon][] = [
  ['index', 'Início', House],
  ['lancamentos', 'Lançamentos', ArrowRightLeft],
  ['relatorios', 'Relatórios', ChartColumn],
  ['limites', 'Limites', Target],
  ['mais', 'Mais', Menu],
];

export default function TabsLayout() {
  return (
    <Tabs screenOptions={{ headerShown: false, tabBarShowLabel: false, tabBarActiveTintColor: color.good, tabBarInactiveTintColor: color.muted }}>
      {TABS.map(([name, title, Icon]) => (
        <Tabs.Screen
          key={name}
          name={name}
          options={{ title, tabBarAccessibilityLabel: title, tabBarIcon: ({ color: tint }) => <Icon color={String(tint)} size={26} /> }}
        />
      ))}
    </Tabs>
  );
}
