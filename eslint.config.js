// https://docs.expo.dev/guides/using-eslint/
const { defineConfig } = require('eslint/config');
const expoConfig = require('eslint-config-expo/flat');

module.exports = defineConfig([
  expoConfig,
  {
    // Deno edge functions use npm:/jsr: specifiers and are linted by `deno lint`.
    ignores: ['dist/*', 'supabase/functions/**', '.expo/**'],
  },
  {
    rules: {
      // HTML-entity rule; React Native <Text> renders apostrophes literally.
      'react/no-unescaped-entities': 'off',
    },
  },
]);
