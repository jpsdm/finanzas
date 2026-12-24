import { DarkTheme, Stack, ThemeProvider } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useEffect } from 'react';
import { watchRequests } from '../src/pc-sync';
import { watchSiri } from '../src/siri';
import { color } from '../src/theme';

const theme = {
  ...DarkTheme,
  colors: { ...DarkTheme.colors, background: color.canvas, card: color.panel, border: color.line, text: color.ink, primary: color.good },
};

// quem abre o app direto num lançamento (widget, atalho) precisa das abas por baixo para ter para onde voltar
export const unstable_settings = { anchor: '(tabs)' };

export default function Layout() {
  useEffect(() => watchRequests(), []);
  useEffect(() => watchSiri(), []);
  return (
    <ThemeProvider value={theme}>
      <StatusBar style="light" />
      <Stack screenOptions={{ headerShown: false }}>
        <Stack.Screen name="(tabs)" />
        <Stack.Screen name="lancamento" options={{ presentation: 'modal' }} />
      </Stack>
    </ThemeProvider>
  );
}
