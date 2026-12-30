import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const SRC_ROOT = path.resolve(__dirname, '..', '..', '..');
const UI_ROOT = path.join(SRC_ROOT, 'ui');

const EXEMPT_UI_FILES = new Set([
  path.join(UI_ROOT, 'components', 'Book3D.tsx'),
  path.join(UI_ROOT, 'components', 'BookCoverPoster.tsx'),
  path.join(UI_ROOT, 'themes', 'ThemePreviewCard.tsx'),
]);

function collectTsxFiles(dir: string): string[] {
  const results: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === '__tests__') continue;
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...collectTsxFiles(fullPath));
    } else if (entry.isFile() && entry.name.endsWith('.tsx')) {
      results.push(fullPath);
    }
  }
  return results;
}

describe('Theme Color Standard', () => {
  it('disallows hardcoded light-mode Tailwind color classes in UI TSX components', () => {
    const uiFiles = collectTsxFiles(UI_ROOT).filter(
      (filePath) => !EXEMPT_UI_FILES.has(filePath),
    );

    const violations: string[] = [];
    const forbiddenPatterns: ReadonlyArray<{
      readonly label: string;
      readonly regex: RegExp;
    }> = [
      { label: 'solid bg-white', regex: /\bbg-white\b(?!\/)/ },
      { label: 'iOS light canvas bg-[#F2F2F7]', regex: /\bbg-\[#F2F2F7\]/ },
      { label: 'iOS light link text-[#007AFF]', regex: /\btext-\[#007AFF\]/ },
      {
        label: 'raw slate utility class',
        regex: /\b(?:bg|text|border|divide)-slate-\d+\b/,
      },
      {
        label: 'raw pastel light tint background',
        regex: /\bbg-(?:indigo|emerald|amber|red)-50\b/,
      },
    ];

    for (const filePath of uiFiles) {
      const content = fs.readFileSync(filePath, 'utf8');
      const lines = content.split('\n');
      const relPath = path.relative(SRC_ROOT, filePath);

      lines.forEach((line, idx) => {
        for (const { label, regex } of forbiddenPatterns) {
          if (regex.test(line)) {
            violations.push(`${relPath}:${idx + 1} (${label}): ${line.trim()}`);
          }
        }
      });
    }

    expect(violations).toEqual([]);
  });
});
