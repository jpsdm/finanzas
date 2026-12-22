import { DarkTheme, Stack, ThemeProvider } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { color } from '../src/theme';

const theme = {
  ...DarkTheme,
  colors: { ...DarkTheme.colors, background: color.canvas, card: color.panel, border: color.line, text: color.ink, primary: color.good },
};

export default function Layout() {
  return (
    <ThemeProvider value={theme}>
      <StatusBar style="light" />
      <Stack>
        <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
        <Stack.Screen name="lancamento" options={{ presentation: 'modal', title: 'Lançamento' }} />
      </Stack>
    </ThemeProvider>
  );
}
