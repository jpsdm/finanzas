const { version } = require('../../package.json');
const [major, minor, patch] = version.split('.').map(Number);

module.exports = {
  expo: {
    name: 'finanzas',
    slug: 'finanzas',
    scheme: 'finanzas',
    version,
    orientation: 'portrait',
    userInterfaceStyle: 'automatic',
    ios: { bundleIdentifier: 'io.github.jpsdm.finanzas', supportsTablet: true },
    // o Android só aceita atualizar se o código crescer
    android: { package: 'io.github.jpsdm.finanzas', versionCode: major * 10000 + minor * 100 + patch },
    plugins: ['expo-router', 'expo-sqlite'],
  },
};
