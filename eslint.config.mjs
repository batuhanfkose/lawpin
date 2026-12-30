import tseslint from 'typescript-eslint';

export default [
  { ignores: ['.probe/**', 'coverage/**', '**/dist/**', 'node_modules/**'] },
  ...tseslint.configs.recommended,
  { rules: { 'no-eval': 'error', 'no-implied-eval': 'error' } },
];
