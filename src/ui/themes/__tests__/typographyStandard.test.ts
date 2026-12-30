import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { THEME_IDS } from '../../../domain/themes';
import {
  TYPOGRAPHY_ROLES,
  TYPOGRAPHY_TOKEN_SUFFIXES,
} from '../typography';

const SRC_ROOT = path.resolve(__dirname, '..', '..', '..');
const INDEX_CSS_PATH = path.join(SRC_ROOT, 'index.css');
const UI_ROOT = path.join(SRC_ROOT, 'ui');

const EXEMPT_UI_FILES = new Set([
  path.join(UI_ROOT, 'components', 'Book3D.tsx'),
  path.join(UI_ROOT, 'components', 'BookCoverPoster.tsx'),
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

function extractThemeBlock(css: string, themeId: string): string {
  const selector = `[data-theme="${themeId}"]`;
  const idx = css.indexOf(selector);
  if (idx === -1) {
    throw new Error(`Missing theme selector ${selector} in src/index.css`);
  }
  const openBrace = css.indexOf('{', idx);
  let depth = 0;
  for (let i = openBrace; i < css.length; i += 1) {
    if (css[i] === '{') depth += 1;
    else if (css[i] === '}') {
      depth -= 1;
      if (depth === 0) {
        return css.slice(openBrace + 1, i);
      }
    }
  }
  throw new Error(`Unclosed CSS block for ${selector}`);
}

describe('Typography Design Standard', () => {
  it('defines all 10 semantic .type-* classes in src/index.css', () => {
    const css = fs.readFileSync(INDEX_CSS_PATH, 'utf8');
    for (const role of TYPOGRAPHY_ROLES) {
      expect(css).toContain(`.type-${role} {`);
    }
  });

  it('defines all 5 typography tokens per role for every registered theme', () => {
    const css = fs.readFileSync(INDEX_CSS_PATH, 'utf8');
    for (const themeId of THEME_IDS) {
      const block = extractThemeBlock(css, themeId);
      for (const role of TYPOGRAPHY_ROLES) {
        for (const suffix of TYPOGRAPHY_TOKEN_SUFFIXES) {
          const token = `--type-${role}-${suffix}:`;
          expect(
            block.includes(token),
            `Theme "${themeId}" is missing ${token}`,
          ).toBe(true);
        }
      }
    }
  });

  it('enforces .type-* semantic roles across all UI TSX components (no ad-hoc font sizes/families)', () => {
    const uiFiles = collectTsxFiles(UI_ROOT).filter(
      (filePath) => !EXEMPT_UI_FILES.has(filePath),
    );

    const violations: string[] = [];
    const forbiddenPatterns: ReadonlyArray<{
      readonly label: string;
      readonly regex: RegExp;
    }> = [
      { label: 'inline fontFamily', regex: /\bfontFamily\s*:/ },
      { label: 'inline fontSize', regex: /\bfontSize\s*:/ },
      { label: 'arbitrary text-[Npx/rem] size', regex: /\btext-\[\d/ },
      {
        label: 'raw Tailwind text-(xs|sm|base|lg|xl|2xl|3xl)',
        regex: /\btext-(?:xs|sm|base|lg|xl|2xl|3xl)\b/,
      },
      {
        label: 'raw Tailwind font-(serif|sans|mono)',
        regex: /\bfont-(?:serif|sans|mono)\b/,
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
