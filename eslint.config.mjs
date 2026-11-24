import js from '@eslint/js';
import firebaseRulesPlugin from '@firebase/eslint-plugin-security-rules';

export default [
  {
    ignores: [
      'dist/**/*',
      'node_modules/**/*',
      'build/**/*',
      'coverage/**/*',
      '.husky/**/*',
      'public/**/*',
      '**/*.ts',
      '**/*.tsx',
    ],
  },
  {
    files: ['**/*.{js,mjs}'],
    ...js.configs.recommended,
  },
  firebaseRulesPlugin.configs['flat/recommended'],
];
