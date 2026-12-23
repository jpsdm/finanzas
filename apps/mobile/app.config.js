const { version } = require('../../package.json');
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
    ios: {
      bundleIdentifier: 'io.github.jpsdm.finanzas',
      supportsTablet: true,
      // a sincronização fala com o computador na rede de casa
      infoPlist: {
        NSLocalNetworkUsageDescription: 'Sincronizar com o finanzas do seu computador pela rede Wi-Fi.',
        NSAppTransportSecurity: { NSAllowsLocalNetworking: true },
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
      'expo-sqlite',
      ['expo-splash-screen', { image: './assets/splash.png', imageWidth: 180, backgroundColor: '#111110' }],
      ['expo-camera', { cameraPermission: 'Ler o código de pareamento na tela do computador.', recordAudioAndroid: false }],
      // HTTP na rede local: o conteúdo já vai cifrado com a chave do pareamento
      ['expo-build-properties', { android: { usesCleartextTraffic: true } }],
    ],
  },
};
