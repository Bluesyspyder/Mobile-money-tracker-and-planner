// https://docs.expo.dev/guides/using-eslint/
const { defineConfig } = require('eslint/config');
const expoConfig = require('eslint-config-expo/flat');

module.exports = defineConfig([
  expoConfig,
  {
    // The Edge Function runs on Deno (npm: imports, a Deno global), so the app's tooling cannot check it.
    ignores: ['dist/*', 'supabase/functions/*/index.ts'],
  },
]);
