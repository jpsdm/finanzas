const fs = require('node:fs');
const path = require('node:path');
const { withAndroidManifest, withDangerousMod, withGradleProperties, withMainActivity, withStringsXml, withXcodeProject, AndroidConfig } = require('expo/config-plugins');

const SHORTCUTS = [
  { id: 'despesa', label: 'Nova despesa', type: 'expense', color: '#df535e', glyph: 'M18,24L30,24' },
  { id: 'receita', label: 'Nova receita', type: 'income', color: '#43b466', glyph: 'M18,24L30,24M24,18L24,30' },
];

/** Círculo da cor do tipo com − ou +, usado nos atalhos e no widget. */
const sign = ({ color, glyph }) => `<vector xmlns:android="http://schemas.android.com/apk/res/android" android:width="48dp" android:height="48dp" android:viewportWidth="48" android:viewportHeight="48">
  <path android:fillColor="${color}" android:pathData="M24,9a15,15 0,1 0,0.001 0z" />
  <path android:strokeColor="#ffffff" android:strokeWidth="3" android:strokeLineCap="round" android:pathData="${glyph}" />
</vector>
`;

/** Android: segurar o ícone mostra os atalhos, que abrem o formulário pelo link do app. */
function withShortcuts(config) {
  config = withStringsXml(config, (c) => {
    c.modResults = AndroidConfig.Strings.setStringItem(
      SHORTCUTS.map((x) => ({ _: x.label, $: { name: `shortcut_${x.id}` } })),
      c.modResults,
    );
    return c;
  });
  config = withAndroidManifest(config, (c) => {
    const activity = AndroidConfig.Manifest.getMainActivityOrThrow(c.modResults);
    activity['meta-data'] = [
      ...(activity['meta-data'] ?? []).filter((x) => x.$['android:name'] !== 'android.app.shortcuts'),
      { $: { 'android:name': 'android.app.shortcuts', 'android:resource': '@xml/shortcuts' } },
    ];
    return c;
  });
  return withDangerousMod(config, [
    'android',
    (c) => {
      const res = path.join(c.modRequest.platformProjectRoot, 'app/src/main/res');
      fs.mkdirSync(path.join(res, 'drawable'), { recursive: true });
      for (const x of SHORTCUTS) fs.writeFileSync(path.join(res, 'drawable', `sign_${x.type}.xml`), sign(x));
      const folder = path.join(res, 'xml');
      fs.mkdirSync(folder, { recursive: true });
      const items = SHORTCUTS.map(
        (x) => `  <shortcut android:shortcutId="${x.id}" android:icon="@drawable/sign_${x.type}" android:shortcutShortLabel="@string/shortcut_${x.id}">
    <intent android:action="android.intent.action.VIEW" android:targetPackage="${c.android.package}" android:data="finanzas://lancamento?type=${x.type}" />
  </shortcut>`,
      );
      fs.writeFileSync(
        path.join(folder, 'shortcuts.xml'),
        `<?xml version="1.0" encoding="utf-8"?>\n<shortcuts xmlns:android="http://schemas.android.com/apk/res/android">\n${items.join('\n')}\n</shortcuts>\n`,
      );
      return c;
    },
  ]);
}

const eye = (extra) => `<vector xmlns:android="http://schemas.android.com/apk/res/android" android:width="24dp" android:height="24dp" android:viewportWidth="24" android:viewportHeight="24">
  <path android:strokeColor="#9a9993" android:strokeWidth="2" android:strokeLineCap="round" android:pathData="M2,12s3.500,-7 10,-7 10,7 10,7 -3.500,7 -10,7 -10,-7 -10,-7z" />
  <path android:strokeColor="#9a9993" android:strokeWidth="2" android:pathData="M12,9a3,3 0,1 0,0.001 0z" />${extra}
</vector>
`;
const background = (color, radius) => `<shape xmlns:android="http://schemas.android.com/apk/res/android">
  <solid android:color="${color}" />
  <corners android:radius="${radius}" />
</shape>
`;
const textView = (id, size, color, more = '') =>
  `<TextView android:id="@+id/${id}" android:layout_width="match_parent" android:layout_height="wrap_content" android:textSize="${size}" android:textColor="${color}" android:maxLines="1" ${more}/>`;
const provider = (layout, width, height, description) => `<appwidget-provider xmlns:android="http://schemas.android.com/apk/res/android"
  android:minWidth="${width}dp" android:minHeight="${height}dp" android:resizeMode="horizontal|vertical" android:widgetCategory="home_screen"
  android:initialLayout="@layout/${layout}" android:previewLayout="@layout/${layout}" android:description="@string/${description}" android:updatePeriodMillis="1800000" />
`;
const root = 'xmlns:android="http://schemas.android.com/apk/res/android" android:layout_width="match_parent" android:layout_height="match_parent" android:background="@drawable/widget_background" android:padding="14dp"';

const RESOURCES = {
  'drawable/widget_background.xml': background('#1c1b1a', '20dp'),
  'drawable/widget_expense.xml': background('#3a2326', '14dp'),
  'drawable/widget_income.xml': background('#1f3327', '14dp'),
  'drawable/widget_eye.xml': eye(''),
  'drawable/widget_eye_off.xml': eye('\n  <path android:strokeColor="#9a9993" android:strokeWidth="2" android:pathData="M3,3L21,21" />'),
  'layout/widget_balance.xml': `<LinearLayout ${root} android:id="@+id/root" android:orientation="vertical">
  <LinearLayout android:layout_width="match_parent" android:layout_height="wrap_content" android:gravity="center_vertical">
    <TextView android:layout_width="0dp" android:layout_height="wrap_content" android:layout_weight="1" android:text="Saldo" android:textSize="13sp" android:textColor="#9a9993" />
    <ImageView android:id="@+id/toggle" android:layout_width="32dp" android:layout_height="32dp" android:padding="4dp" android:src="@drawable/widget_eye" />
  </LinearLayout>
  ${textView('balance', '24sp', '#f3f2ee', 'android:textStyle="bold" ')}
  ${textView('spent', '13sp', '#f5c48a')}
  ${textView('at', '11sp', '#9a9993')}
</LinearLayout>
`,
  'layout/widget_new_entry.xml': `<LinearLayout ${root.replace('14dp', '8dp')} android:orientation="horizontal" android:baselineAligned="false">
  ${['expense|Despesa', 'income|Receita']
    .map((x, i) => {
      const [id, label] = x.split('|');
      return `<LinearLayout android:id="@+id/${id}" android:layout_width="0dp" android:layout_height="match_parent" android:layout_weight="1" android:orientation="vertical" android:gravity="center" android:background="@drawable/widget_${id}" android:contentDescription="Nova ${label.toLowerCase()}"${i ? ' android:layout_marginStart="8dp"' : ''}>
    <ImageView android:layout_width="40dp" android:layout_height="40dp" android:src="@drawable/sign_${id}" />
    <TextView android:layout_width="wrap_content" android:layout_height="wrap_content" android:text="${label}" android:textStyle="bold" android:textSize="13sp" android:textColor="#f3f2ee" />
  </LinearLayout>`;
    })
    .join('\n  ')}
</LinearLayout>
`,
  'xml/widget_balance_info.xml': provider('widget_balance', 180, 110, 'widget_balance'),
  'xml/widget_new_entry_info.xml': provider('widget_new_entry', 180, 50, 'widget_new_entry'),
};

const RECEIVERS = [
  ['BalanceWidget', 'widget_balance_info', 'Saldo'],
  ['NewEntryWidget', 'widget_new_entry_info', 'Lançar'],
];

function withWidgets(config) {
  // a pasta app-intents é só Swift. Sem isto o Gradle falha no Windows (a lista perde as aspas no cmd)
  config = withGradleProperties(config, (c) => {
    const key = 'expo.inlineModules.watchedDirectories';
    c.modResults = [...c.modResults.filter((p) => p.key !== key), { type: 'property', key, value: '[]' }];
    return c;
  });
  config = withStringsXml(config, (c) => {
    c.modResults = AndroidConfig.Strings.setStringItem(
      [
        { _: 'Saldo das contas e gasto do mês', $: { name: 'widget_balance' } },
        { _: 'Nova despesa ou receita', $: { name: 'widget_new_entry' } },
      ],
      c.modResults,
    );
    return c;
  });
  config = withAndroidManifest(config, (c) => {
    const app = AndroidConfig.Manifest.getMainApplicationOrThrow(c.modResults);
    const names = RECEIVERS.map(([name]) => `.${name}`);
    app.receiver = [
      ...(app.receiver ?? []).filter((r) => !names.includes(r.$['android:name'])),
      ...RECEIVERS.map(([name, info, label]) => ({
        $: { 'android:name': `.${name}`, 'android:label': label, 'android:exported': 'true' },
        'intent-filter': [{ action: [{ $: { 'android:name': 'android.appwidget.action.APPWIDGET_UPDATE' } }] }],
        'meta-data': [{ $: { 'android:name': 'android.appwidget.provider', 'android:resource': `@xml/${info}` } }],
      })),
    ];
    return c;
  });
  // ao sair do app, o widget já mostra o que você acabou de lançar
  config = withMainActivity(config, (c) => {
    if (!c.modResults.contents.includes('BalanceWidget.refresh')) {
      c.modResults.contents = c.modResults.contents.replace(
        /\n}\s*$/,
        '\n\n  override fun onPause() {\n    super.onPause()\n    BalanceWidget.refresh(this)\n  }\n}\n',
      );
    }
    return c;
  });
  return withDangerousMod(config, [
    'android',
    (c) => {
      const main = path.join(c.modRequest.platformProjectRoot, 'app/src/main');
      for (const [file, content] of Object.entries(RESOURCES)) {
        const target = path.join(main, 'res', file);
        fs.mkdirSync(path.dirname(target), { recursive: true });
        fs.writeFileSync(target, content);
      }
      const folder = path.join(main, 'java', ...c.android.package.split('.'));
      const source = fs.readFileSync(path.join(__dirname, 'android/Widgets.kt'), 'utf8');
      fs.writeFileSync(path.join(folder, 'Widgets.kt'), source.replaceAll('__PACKAGE__', c.android.package));
      return c;
    },
  ]);
}

/** Ajuste pontual no código nativo de uma dependência; falha alto se ela mudar. */
function patchPackage(projectRoot, name, file, from, to) {
  const target = path.join(path.dirname(require.resolve(`${name}/package.json`, { paths: [projectRoot] })), file);
  const source = fs.readFileSync(target, 'utf8');
  if (source.includes(to)) return;
  if (!source.includes(from)) throw new Error(`${name} mudou: revise o ajuste em ${file}`);
  fs.writeFileSync(target, source.replaceAll(from, to));
}

/**
 * Dois ajustes no iOS:
 * - o AltStore troca o nome do App Group ao assinar e grava o novo em `ALTAppGroups`; o expo-widgets só lê o original
 *   (por isso ele compila do código: `expo.autolinking.ios.buildFromSource` no package.json).
 * - com cenas (SDK 58), o atalho que abre o app do zero chega por `performActionFor`, e o expo-quick-actions
 *   só olhava as opções de lançamento.
 */
function withPatches(config) {
  return withDangerousMod(config, [
    'ios',
    (c) => {
      const root = c.modRequest.projectRoot;
      const original = 'Bundle.main.object(forInfoDictionaryKey: "ExpoWidgetsAppGroupIdentifier") as? String';
      const signed = `((Bundle.main.object(forInfoDictionaryKey: "ALTAppGroups") as? [String])?.first { $0.hasPrefix("group.${c.ios.bundleIdentifier}") } ?? ${original})`;
      for (const file of ['ios/WidgetsStorage.swift', 'ios/Widgets/TimelineProvider.swift']) {
        patchPackage(root, 'expo-widgets', file, original, signed);
      }
      const posted = 'NotificationCenter.default.post(name: Notification.Name(onQuickAction), object: shortcutItem)';
      patchPackage(root, 'expo-quick-actions', 'ios/AppDelegate.swift', posted, `initialAction = shortcutItem\n    ${posted}`);
      return c;
    },
  ]);
}

/** iOS: as frases da Siri estão em português, então o idioma base do projeto também precisa estar. */
function withPortuguese(config) {
  return withXcodeProject(config, (c) => {
    const project = c.modResults.getFirstProject().firstProject;
    project.developmentRegion = '"pt-BR"';
    project.knownRegions = [...new Set([...(project.knownRegions ?? []), '"pt-BR"'])];
    return c;
  });
}

module.exports = (config) => withPatches(withPortuguese(withWidgets(withShortcuts(config))));
