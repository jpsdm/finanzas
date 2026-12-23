import { DarkTheme, Stack, ThemeProvider } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useEffect } from 'react';
import { watchRequests } from '../src/pc-sync';
import { color } from '../src/theme';

const theme = {
  ...DarkTheme,
  colors: { ...DarkTheme.colors, background: color.canvas, card: color.panel, border: color.line, text: color.ink, primary: color.good },
};

export default function Layout() {
  useEffect(() => watchRequests(), []);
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
