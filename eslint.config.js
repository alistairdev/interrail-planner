import reactHooks from 'eslint-plugin-react-hooks';
import tseslint from 'typescript-eslint';

export default tseslint.config(
  {
    ignores: ['**/dist/**', '**/coverage/**', '**/node_modules/**', '**/*.js', '**/*.mjs'],
  },
  {
    files: ['**/*.{ts,tsx}'],
    extends: [tseslint.configs.strictTypeChecked, tseslint.configs.stylisticTypeChecked],
    languageOptions: {
      parserOptions: {
        projectService: {
          allowDefaultProject: [
            'vitest.config.ts',
            'apps/server/vitest.config.ts',
            'packages/*/vitest.config.ts',
          ],
        },
        tsconfigRootDir: import.meta.dirname,
      },
    },
    linterOptions: {
      noInlineConfig: true,
      reportUnusedDisableDirectives: 'error',
    },
    rules: {
      '@typescript-eslint/no-explicit-any': 'error',
      '@typescript-eslint/consistent-type-assertions': ['error', { assertionStyle: 'never' }],
      '@typescript-eslint/no-unused-vars': [
        'error',
        { args: 'all', caughtErrors: 'all', ignoreRestSiblings: false },
      ],
      'no-restricted-syntax': [
        'error',
        {
          selector: 'Literal[value=/transitous/i]',
          message: 'Transitous references belong in packages/routing only.',
        },
        {
          selector: 'TemplateElement[value.raw=/transitous/i]',
          message: 'Transitous references belong in packages/routing only.',
        },
        {
          selector: 'TemplateElement[value.cooked=/transitous/i]',
          message: 'Transitous references belong in packages/routing only.',
        },
      ],
    },
  },
  {
    files: ['**/*.test.{ts,tsx}'],
    rules: {
      '@typescript-eslint/consistent-type-assertions': ['error', { assertionStyle: 'as' }],
    },
  },
  {
    files: ['packages/core/**/*.{ts,tsx}'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            '@interrail/db',
            '@interrail/db/*',
            '@interrail/server',
            '@interrail/server/*',
            '@interrail/web',
            '@interrail/web/*',
            '@interrail/routing',
            '@interrail/routing/*',
            'node:*',
          ],
        },
      ],
      'no-restricted-globals': [
        'error',
        { name: 'Date', message: 'Use Temporal from @js-temporal/polyfill instead.' },
        { name: 'fetch', message: 'packages/core must not perform I/O.' },
        { name: 'process', message: 'packages/core must not read process state.' },
      ],
    },
  },
  {
    files: ['packages/routing/**/*.{ts,tsx}', 'apps/**/*.{ts,tsx}'],
    rules: {
      'no-restricted-globals': [
        'error',
        { name: 'Date', message: 'Use Temporal from @js-temporal/polyfill instead.' },
      ],
    },
  },
  {
    files: ['packages/routing/**/*.{ts,tsx}'],
    rules: {
      'no-restricted-syntax': 'off',
    },
  },
  {
    files: ['apps/web/**/*.{ts,tsx}'],
    extends: [reactHooks.configs.flat.recommended],
  },
);
