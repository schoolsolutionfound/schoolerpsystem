// https://docs.expo.dev/guides/using-eslint/
const { defineConfig } = require('eslint/config');
const expoConfig = require("eslint-config-expo/flat");

module.exports = defineConfig([
  expoConfig,
  {
    // React Compiler readiness checks (eslint-plugin-react-hooks v7, arrived
    // with the Expo SDK 58 upgrade). The compiler is not enabled in this app, so
    // these flag style rather than bugs: keep them visible as warnings and fix
    // them as files are touched. rules-of-hooks stays an error.
    rules: {
      'react-hooks/set-state-in-effect': 'warn',
      'react-hooks/refs': 'warn',
      'react-hooks/immutability': 'warn',
      'react-hooks/purity': 'warn',
      'react-hooks/preserve-manual-memoization': 'warn',
    },
  },
  {
    files: ['scripts/**/*.js'],
    languageOptions: { globals: { __dirname: 'readonly', require: 'readonly', module: 'writable', process: 'readonly' } },
  },
  {
    ignores: [
      "dist/*",
      "server/**",
      "developer-console/**",
      ".expo/**",
      "node_modules/**",
      "expo-env.d.ts",
    ],
  }
]);
