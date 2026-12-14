// Adds Android static app shortcuts (long-press the app icon -> "Add expense" etc.).
// Each shortcut just opens a deep link (moneymanager://...), which expo-router turns into a screen.
const fs = require('fs');
const path = require('path');
const { withAndroidManifest, withDangerousMod, withStringsXml, AndroidConfig } = require('expo/config-plugins');

const SHORTCUTS = [
  { id: 'add_expense', short: 'Add expense', long: 'Add an expense', link: 'moneymanager://add' },
  { id: 'add_income', short: 'Add income', long: 'Add income', link: 'moneymanager://add?type=income' },
  { id: 'reports', short: 'Reports', long: 'View reports', link: 'moneymanager://reports' },
];

const escapeXml = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');

module.exports = function withShortcuts(config) {
  const pkg = config.android && config.android.package;
  if (!pkg) throw new Error('withShortcuts: set expo.android.package in app.json');

  // 1. res/values/strings.xml: shortcut labels must be string resources.
  config = withStringsXml(config, (c) => {
    for (const s of SHORTCUTS) {
      c.modResults = AndroidConfig.Strings.setStringItem(
        [
          { $: { name: `shortcut_${s.id}_short`, translatable: 'false' }, _: s.short },
          { $: { name: `shortcut_${s.id}_long`, translatable: 'false' }, _: s.long },
        ],
        c.modResults,
      );
    }
    return c;
  });

  // 2. res/xml/shortcuts.xml
  config = withDangerousMod(config, [
    'android',
    async (c) => {
      const dir = path.join(c.modRequest.platformProjectRoot, 'app', 'src', 'main', 'res', 'xml');
      fs.mkdirSync(dir, { recursive: true });
      const items = SHORTCUTS.map(
        (s) => `  <shortcut
    android:shortcutId="${s.id}"
    android:enabled="true"
    android:icon="@mipmap/ic_launcher"
    android:shortcutShortLabel="@string/shortcut_${s.id}_short"
    android:shortcutLongLabel="@string/shortcut_${s.id}_long">
    <intent
      android:action="android.intent.action.VIEW"
      android:targetPackage="${pkg}"
      android:targetClass="${pkg}.MainActivity"
      android:data="${escapeXml(s.link)}" />
  </shortcut>`,
      ).join('\n');
      fs.writeFileSync(
        path.join(dir, 'shortcuts.xml'),
        `<?xml version="1.0" encoding="utf-8"?>\n<shortcuts xmlns:android="http://schemas.android.com/apk/res/android">\n${items}\n</shortcuts>\n`,
      );
      return c;
    },
  ]);

  // 3. Point the launcher activity at the shortcuts file.
  config = withAndroidManifest(config, (c) => {
    const app = AndroidConfig.Manifest.getMainApplicationOrThrow(c.modResults);
    const main = (app.activity || []).find((a) => a.$['android:name'] === '.MainActivity');
    if (!main) throw new Error('withShortcuts: MainActivity not found in AndroidManifest');
    main['meta-data'] = (main['meta-data'] || []).filter((m) => m.$['android:name'] !== 'android.app.shortcuts');
    main['meta-data'].push({ $: { 'android:name': 'android.app.shortcuts', 'android:resource': '@xml/shortcuts' } });
    return c;
  });

  return config;
};
