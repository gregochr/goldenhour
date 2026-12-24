import js from '@eslint/js';
import reactPlugin from 'eslint-plugin-react';
import reactHooks from 'eslint-plugin-react-hooks';
import jsxA11y from 'eslint-plugin-jsx-a11y';
import globals from 'globals';

// Browser globals that read like local names. A binding dropped from a destructure or an import (`origin`, `name`,
// `status`) then resolves to the `window` property and passes lint and the build. Write `window.x` where the global is
// meant. `isNaN` and `isFinite` are left out on purpose: the code calls them as functions.
const BROWSER_GLOBALS = [
  'addEventListener', 'blur', 'close', 'closed', 'confirm', 'defaultStatus', 'defaultstatus', 'event',
  'external', 'find', 'focus', 'frameElement', 'frames', 'history', 'innerHeight', 'innerWidth', 'location',
  'locationbar', 'menubar', 'moveBy', 'moveTo', 'name', 'onblur', 'onerror', 'onfocus', 'onload', 'onresize',
  'onunload', 'open', 'opener', 'opera', 'origin', 'outerHeight', 'outerWidth', 'pageXOffset', 'pageYOffset',
  'parent', 'print', 'removeEventListener', 'resizeBy', 'resizeTo', 'screen', 'screenLeft', 'screenTop',
  'screenX', 'screenY', 'scroll', 'scrollbars', 'scrollBy', 'scrollTo', 'scrollX', 'scrollY', 'self',
  'status', 'statusbar', 'stop', 'toolbar', 'top',
];

export default [
  js.configs.recommended,
  {
    files: ['src/**/*.{js,jsx}'],
    plugins: {
      react: reactPlugin,
      'react-hooks': reactHooks,
      'jsx-a11y': jsxA11y,
    },
    languageOptions: {
      ecmaVersion: 2022,
      sourceType: 'module',
      globals: {
        ...globals.browser,
        ...globals.es2021,
      },
      parserOptions: {
        ecmaFeatures: { jsx: true },
      },
    },
    settings: {
      react: { version: '19.2' },
    },
    rules: {
      ...reactPlugin.configs.recommended.rules,
      ...reactHooks.configs.recommended.rules,
      ...jsxA11y.configs.recommended.rules,
      'react/react-in-jsx-scope': 'off',
      'react/prop-types': 'warn',
      'no-unused-vars': 'warn',
      'no-restricted-globals': ['error', ...BROWSER_GLOBALS],
      // Size and complexity. These are `error`, not `warn`, because ESLint's bulk suppressions only count
      // severity-2 messages: at `warn` every entry in eslint-suppressions.json would read as unused and fail lint.
      // The existing debt is the baseline in eslint-suppressions.json (see eslint-suppressions.README.md): a new
      // violation fails lint, and a cleanup must prune the file.
      complexity: ['error', 15],
      'max-lines': ['error', { max: 500, skipBlankLines: true, skipComments: true }],
      'max-lines-per-function': ['error', { max: 80, skipBlankLines: true, skipComments: true }],
      'max-statements': ['error', 40],
      'max-depth': ['error', 4],
      'max-params': ['error', 5],
    },
  },
  {
    // Node scripts (the vendored-geometry generator). `npm run lint` only walks `src`, so these
    // are not gated today — but they are real source, and without a Node globals block every
    // `process`/`console` reads as no-undef the moment anyone widens that glob.
    files: ['scripts/**/*.{js,mjs}'],
    languageOptions: {
      ecmaVersion: 2022,
      sourceType: 'module',
      globals: { ...globals.node },
    },
  },
  {
    files: ['src/test/**/*.{js,jsx}'],
    languageOptions: {
      globals: {
        ...globals.browser,
        ...globals.node,
        ...globals.es2021,
        describe: 'readonly',
        it: 'readonly',
        expect: 'readonly',
        beforeEach: 'readonly',
        afterEach: 'readonly',
        vi: 'readonly',
      },
    },
    rules: {
      'react/prop-types': 'off',
      // A describe block is one long function by design; complexity, max-depth and max-params stay on.
      'max-lines': 'off',
      'max-lines-per-function': 'off',
      'max-statements': 'off',
    },
  },
];
