import { describe, expect, it } from 'vitest';
import {
  computeBookSpineDepth,
  extractPaletteFromImageData,
  formatSpineAuthor,
} from '../book3dAppearance';

function createPixelBuffer(
  width: number,
  height: number,
  fill: (x: number, y: number) => [number, number, number, number],
): Uint8ClampedArray {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const [r, g, b, a] = fill(x, y);
      const idx = (y * width + x) * 4;
      data[idx] = r;
      data[idx + 1] = g;
      data[idx + 2] = b;
      data[idx + 3] = a;
    }
  }
  return data;
}

describe('computeBookSpineDepth', () => {
  it('scales monotonically with pageCount and always returns an even integer >= 14', () => {
    const thin = computeBookSpineDepth(100, 144, 'Thin Book');
    const medium = computeBookSpineDepth(400, 144, 'Medium Book');
    const thick = computeBookSpineDepth(900, 144, 'Thick Book');

    expect(thin).toBeGreaterThanOrEqual(14);
    expect(thin % 2).toBe(0);
    expect(medium % 2).toBe(0);
    expect(thick % 2).toBe(0);
    expect(thin).toBeLessThan(medium);
    expect(medium).toBeLessThan(thick);
  });

  it('clamps extreme page counts cleanly', () => {
    const minClamped = computeBookSpineDepth(10, 144, 'Pamphlet');
    const atMin = computeBookSpineDepth(60, 144, 'Pamphlet');
    const maxClamped = computeBookSpineDepth(5000, 144, 'Encyclopedia');
    const atMax = computeBookSpineDepth(1100, 144, 'Encyclopedia');

    expect(minClamped).toBe(atMin);
    expect(maxClamped).toBe(atMax);
  });

  it('produces a deterministic even integer when pageCount is null', () => {
    const a = computeBookSpineDepth(null, 144, 'Dune');
    const b = computeBookSpineDepth(null, 144, 'Dune');

    expect(a).toBe(b);
    expect(a).toBeGreaterThanOrEqual(14);
    expect(a % 2).toBe(0);
  });
});

describe('extractPaletteFromImageData', () => {
  it('extracts left-edge binding color, light text, and interior accent on dark covers', () => {
    const width = 24;
    const height = 36;
    const pixels = createPixelBuffer(width, height, (x) => {
      if (x <= 3) {
        return [15, 23, 42, 255]; // #0f172a slate-900
      }
      return [225, 29, 72, 255]; // #e11d48 rose-600
    });

    const palette = extractPaletteFromImageData(pixels, width, height, 'Test');

    expect(palette.source).toBe('cover-sampled');
    expect(palette.isDarkSpine).toBe(true);
    expect(palette.spineBg).toBe('#0f172a');
    expect(palette.spineText).toBe('#f8fafc');
    expect(palette.spineAccent).toBe('#e11d48');
  });

  it('switches to dark ink spineText on bright/white covers', () => {
    const width = 24;
    const height = 36;
    const pixels = createPixelBuffer(width, height, (x) => {
      if (x <= 3) {
        return [248, 250, 252, 255]; // #f8fafc
      }
      return [37, 99, 235, 255]; // #2563eb
    });

    const palette = extractPaletteFromImageData(pixels, width, height, 'Bright Book');

    expect(palette.source).toBe('cover-sampled');
    expect(palette.isDarkSpine).toBe(false);
    expect(palette.spineText).toBe('#0f172a');
  });

  it('falls back to deterministic title palette on transparent/empty buffers', () => {
    const pixels = createPixelBuffer(24, 36, () => [0, 0, 0, 0]);
    const palette = extractPaletteFromImageData(pixels, 24, 36, 'Fallback Book');

    expect(palette.source).toBe('fallback');
    expect(palette.isDarkSpine).toBe(true);
  });
});

describe('formatSpineAuthor', () => {
  it('returns null for empty author lists', () => {
    expect(formatSpineAuthor([])).toBeNull();
    expect(formatSpineAuthor(['   '])).toBeNull();
  });

  it('returns full name when <= 18 characters', () => {
    expect(formatSpineAuthor(['Martin Kleppmann'])).toBe('Martin Kleppmann');
    expect(formatSpineAuthor(['Frank Herbert'])).toBe('Frank Herbert');
  });

  it('shortens long author names to surname', () => {
    expect(formatSpineAuthor(['Gabriel Garcia Marquez'])).toBe('Marquez');
  });
});
