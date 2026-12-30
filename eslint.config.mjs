import js from '@eslint/js';
import globals from 'globals';
export default [
  { ignores: ['.checks/coverage/**', '.checks/results/**'] },
  js.configs.recommended,
  { files: ['**/*.mjs', 'test/*.js'], languageOptions: { globals: globals.node } },
  { files: ['test/e2e.test.js'], languageOptions: { globals: { ...globals.browser, csh: 'readonly' } } },
  { files: ['.checks/*.js', 'test/*.vitest.mjs'], languageOptions: { globals: globals.browser } },
  {
    rules: {
      'no-empty': 'error',
      'no-restricted-syntax': [
        'error',
        {
          selector: 'MemberExpression[property.name=/^(skip|only|todo|fixme|skipIf|runIf)$/]',
          message: 'Run the full suite.',
        },
      ],
    },
  },
];
