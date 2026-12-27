import js from '@eslint/js';
import tseslint from 'typescript-eslint';
import reactHooks from 'eslint-plugin-react-hooks';

const layerPatterns = (layers, layerName) =>
  layers.map((target) => ({
    group: [
      `**/${target}`,
      `**/${target}/**`,
      `../${target}`,
      `../${target}/**`,
      `../../${target}`,
      `../../${target}/**`,
    ],
    message: `Hexagonal boundary violation: ${layerName} cannot import from ${target}.`,
  }));

export default tseslint.config(
  {
    ignores: [
      'dist/**',
      'node_modules/**',
      'playwright-report/**',
      'test-results/**',
      '.cloudflare/**',
    ],
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    files: ['src/**/*.{ts,tsx}'],
    plugins: {
      'react-hooks': reactHooks,
    },
    rules: {
      ...reactHooks.configs.recommended.rules,
    },
  },
  // 1. src/domain/** — pure TypeScript only
  {
    files: ['src/domain/**/*.{ts,tsx}'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          paths: [
            {
              name: 'react',
              message: 'Hexagonal boundary violation: src/domain cannot import react.',
            },
            {
              name: 'react-dom',
              message: 'Hexagonal boundary violation: src/domain cannot import react-dom.',
            },
            {
              name: 'barcode-detector',
              message:
                'Hexagonal boundary violation: src/domain cannot import barcode-detector.',
            },
            {
              name: 'lucide-react',
              message:
                'Hexagonal boundary violation: src/domain cannot import lucide-react.',
            },
          ],
          patterns: [
            ...layerPatterns(
              ['ports', 'application', 'adapters', 'composition', 'ui'],
              'src/domain',
            ),
            {
              group: ['react/*', 'react-dom/*', 'barcode-detector/*', 'lucide-react/*'],
              message:
                'Hexagonal boundary violation: src/domain cannot import UI or I/O libraries.',
            },
          ],
        },
      ],
    },
  },
  // 2. src/ports/** — may only import domain & ports
  {
    files: ['src/ports/**/*.{ts,tsx}'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          paths: [
            {
              name: 'react',
              message: 'Hexagonal boundary violation: src/ports cannot import react.',
            },
            {
              name: 'react-dom',
              message: 'Hexagonal boundary violation: src/ports cannot import react-dom.',
            },
          ],
          patterns: [
            ...layerPatterns(
              ['application', 'adapters', 'composition', 'ui'],
              'src/ports',
            ),
            {
              group: ['react/*', 'react-dom/*'],
              message: 'Hexagonal boundary violation: src/ports cannot import react.',
            },
          ],
        },
      ],
    },
  },
  // 3. src/application/** (excluding __tests__) — may only import domain, ports, application
  {
    files: ['src/application/**/*.{ts,tsx}'],
    ignores: ['src/application/__tests__/**'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          paths: [
            {
              name: 'react',
              message:
                'Hexagonal boundary violation: src/application cannot import react.',
            },
            {
              name: 'react-dom',
              message:
                'Hexagonal boundary violation: src/application cannot import react-dom.',
            },
          ],
          patterns: [
            ...layerPatterns(
              ['adapters', 'composition', 'ui'],
              'src/application',
            ),
            {
              group: ['react/*', 'react-dom/*'],
              message:
                'Hexagonal boundary violation: src/application cannot import react.',
            },
          ],
        },
      ],
    },
  },
  // 3b. src/application/__tests__/** — may import ../adapters/inMemory/**
  {
    files: ['src/application/__tests__/**/*.{ts,tsx}'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          paths: [
            {
              name: 'react',
              message:
                'Hexagonal boundary violation: src/application/__tests__ cannot import react.',
            },
            {
              name: 'react-dom',
              message:
                'Hexagonal boundary violation: src/application/__tests__ cannot import react-dom.',
            },
          ],
          patterns: [
            ...layerPatterns(['composition', 'ui'], 'src/application/__tests__'),
            {
              group: [
                '**/adapters/storage',
                '**/adapters/storage/**',
                '**/adapters/catalog',
                '**/adapters/catalog/**',
                '**/adapters/scanner',
                '**/adapters/scanner/**',
                '**/adapters/system',
                '**/adapters/system/**',
                '../adapters/storage/**',
                '../adapters/catalog/**',
                '../adapters/scanner/**',
                '../adapters/system/**',
              ],
              message:
                'Hexagonal boundary violation: src/application/__tests__ may only import inMemory adapters.',
            },
            {
              group: ['react/*', 'react-dom/*'],
              message:
                'Hexagonal boundary violation: src/application/__tests__ cannot import react.',
            },
          ],
        },
      ],
    },
  },
  // 4. src/adapters/** — may only import domain, ports, adapters, concrete I/O libs
  {
    files: ['src/adapters/**/*.{ts,tsx}'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          paths: [
            {
              name: 'react',
              message: 'Hexagonal boundary violation: src/adapters cannot import react.',
            },
            {
              name: 'react-dom',
              message:
                'Hexagonal boundary violation: src/adapters cannot import react-dom.',
            },
          ],
          patterns: [
            ...layerPatterns(
              ['application', 'composition', 'ui'],
              'src/adapters',
            ),
            {
              group: ['react/*', 'react-dom/*'],
              message: 'Hexagonal boundary violation: src/adapters cannot import react.',
            },
          ],
        },
      ],
    },
  },
  // 5. src/composition/** — may import react for AppContext, blocks ui
  {
    files: ['src/composition/**/*.{ts,tsx}'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: layerPatterns(['ui'], 'src/composition'),
        },
      ],
    },
  },
  // 6. src/ui/** — blocks adapters
  {
    files: ['src/ui/**/*.{ts,tsx}'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: layerPatterns(['adapters'], 'src/ui'),
        },
      ],
    },
  },
);
