import { defineConfig, globalIgnores } from 'eslint/config';
import nextVitals from 'eslint-config-next/core-web-vitals';
import nextTs from 'eslint-config-next/typescript';
import globals from 'globals';

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  globalIgnores([
    'node_modules/**',
    '.next/**',
    'out/**',
    'build/**',
    'coverage/**',
    'playwright-report/**',
    'test-results/**',
    'next-env.d.ts',
  ]),
  {
    files: ['src/**/*.ts', 'src/**/*.tsx'],
    rules: {
      '@typescript-eslint/no-explicit-any': 'error',
    },
  },
  {
    // Plain-JS tooling and tests: no TypeScript compiler sees these, so the
    // scope rules are the only thing standing between a typo and a shipped
    // bug. Measured 2026-12-12: a call to an undefined name inside tools/*.mjs
    // passed eslint (no no-undef in the flat config's default for .mjs) and
    // passed tsc (checkJs is off), i.e. nothing in the repo checked it.
    files: ['tools/**/*.mjs', 'tools/**/*.cjs', 'tools/**/*.js', 'tests/**/*.mjs'],
    languageOptions: { globals: { ...globals.node } },
    rules: {
      // type-aware `@typescript-eslint/no-unused-vars` already reports here;
      // the base rule would only double the same warning.
      'no-undef': 'error',
    },
  },
  {
    files: ['tests/**/*.ts', 'tests/**/*.mjs'],
    rules: {
      // Documented exception (source rule): test-mock typecasting. Even there, prefer proper mocks.
      '@typescript-eslint/no-explicit-any': 'off',
    },
  },
]);

export default eslintConfig;
