import { Tabs } from 'expo-router';
import { LayoutGrid, ListChecks, RefreshCw } from 'lucide-react-native';

export default function TabsLayout() {
  return (
    <Tabs>
      <Tabs.Screen name="index" options={{ title: 'Visão geral', tabBarIcon: ({ color, size }) => <LayoutGrid color={String(color)} size={size} /> }} />
      <Tabs.Screen name="lancamentos" options={{ title: 'Lançamentos', tabBarIcon: ({ color, size }) => <ListChecks color={String(color)} size={size} /> }} />
      <Tabs.Screen name="sincronizar" options={{ title: 'Sincronizar', tabBarIcon: ({ color, size }) => <RefreshCw color={String(color)} size={size} /> }} />
    </Tabs>
  );
}
