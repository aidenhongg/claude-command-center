import js from '@eslint/js';
import tseslint from 'typescript-eslint';
import reactHooks from 'eslint-plugin-react-hooks';

export default tseslint.config(
  // packages/* are self-contained distribution packages (CJS VS Code host, a
  // dependency-free Node hook, an ESM MCP server) with their own runtimes — the
  // root TypeScript/ESM lint config does not apply to them.
  { ignores: ['dist/**', 'node_modules/**', 'test/fixtures/**', 'packages/**'] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    rules: {
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_' }],
    },
  },
  {
    files: ['src/web/**/*.{ts,tsx}'],
    plugins: { 'react-hooks': reactHooks },
    rules: reactHooks.configs.recommended.rules,
  },
);
