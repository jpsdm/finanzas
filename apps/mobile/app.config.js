const { version } = require('./package.json');
const [major, minor, patch] = version.split('-')[0].split('.').map(Number);

module.exports = {
  expo: {
    name: 'finanzas',
    slug: 'finanzas',
    scheme: 'finanzas',
    version,
    orientation: 'portrait',
    userInterfaceStyle: 'dark',
    icon: './assets/icon.png',
    // o Swift dos App Intents precisa ir no alvo do próprio app, não num pod
    experiments: { inlineModules: { watchedDirectories: ['app-intents'] } },
    ios: {
      bundleIdentifier: 'io.github.jpsdm.finanzas',
      supportsTablet: true,
      // a sincronização fala com o computador na rede de casa
      infoPlist: {
        NSLocalNetworkUsageDescription: 'Sincronizar com o finanzas do seu computador pela rede Wi-Fi.',
        NSAppTransportSecurity: { NSAllowsLocalNetworking: true },
        CFBundleDevelopmentRegion: 'pt-BR',
        CFBundleLocalizations: ['pt-BR'],
        // em português a Siri tende a ouvir "finanças"
        INAlternativeAppNames: [{ INAlternativeAppName: 'finanças' }, { INAlternativeAppName: 'finança' }],
      },
    },
    // o Android só aceita atualizar se o código crescer
    android: {
      package: 'io.github.jpsdm.finanzas',
      versionCode: major * 10000 + minor * 100 + patch,
      adaptiveIcon: { foregroundImage: './assets/adaptive-icon.png', backgroundColor: '#111110' },
    },
    plugins: [
      'expo-router',
      'expo-app-intents',
      './plugins/native-extras',
      [
        'expo-widgets',
        {
          groupIdentifier: 'group.io.github.jpsdm.finanzas',
          // no Android os widgets são nativos (plugins/native-extras.js)
          widgets: [
            {
              name: 'BalanceWidget',
              displayName: 'Saldo',
              description: 'Saldo das contas e gasto do mês',
              ios: { supportedFamilies: ['systemSmall', 'systemMedium'] },
            },
            {
              name: 'NewEntryWidget',
              displayName: 'Lançar',
              description: 'Nova despesa ou receita',
              ios: { supportedFamilies: ['systemMedium'] },
            },
          ],
        },
      ],
      [
        'expo-quick-actions',
        {
          iosActions: [
            { id: 'expense', title: 'Nova despesa', icon: 'symbol:minus.circle', params: { href: '/lancamento?type=expense' } },
            { id: 'income', title: 'Nova receita', icon: 'symbol:plus.circle', params: { href: '/lancamento?type=income' } },
          ],
        },
      ],
      'expo-sqlite',
      ['expo-splash-screen', { image: './assets/splash.png', imageWidth: 180, backgroundColor: '#111110' }],
      ['expo-camera', { cameraPermission: 'Ler o código de pareamento na tela do computador.', recordAudioAndroid: false }],
      // HTTP na rede local: o conteúdo já vai cifrado com a chave do pareamento
      ['expo-build-properties', { android: { usesCleartextTraffic: true } }],
    ],
  },
};
