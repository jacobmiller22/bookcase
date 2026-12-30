import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  clearCoverAspectRatioCache,
  computeBookSpineDepth,
  computeHeroBookDimensions,
  extractPaletteFromImageData,
  formatSpineAuthor,
  getCachedCoverAspectRatio,
  measureCoverAspectRatio,
  recordCoverImageDimensions,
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

describe('computeHeroBookDimensions', () => {
  it('returns default 2:3 dimensions when aspect ratio is null or invalid', () => {
    expect(computeHeroBookDimensions(144, null)).toEqual({
      width: 144,
      height: 216,
    });
    expect(computeHeroBookDimensions(96, undefined)).toEqual({
      width: 96,
      height: 144,
    });
    expect(computeHeroBookDimensions(96, 0)).toEqual({
      width: 96,
      height: 144,
    });
    expect(computeHeroBookDimensions(96, Number.NaN)).toEqual({
      width: 96,
      height: 144,
    });
  });

  it('scales width and height to match portrait, wide, square, and landscape covers', () => {
    const portrait = computeHeroBookDimensions(144, 0.65);
    expect(portrait.width / portrait.height).toBeCloseTo(0.65, 1);

    const wide = computeHeroBookDimensions(144, 0.78);
    expect(wide.width / wide.height).toBeCloseTo(0.78, 1);
    expect(wide.width).toBeGreaterThan(portrait.width);

    const square = computeHeroBookDimensions(144, 1.0);
    expect(square.width / square.height).toBeCloseTo(1.0, 1);
    expect(square.width).toBeLessThanOrEqual(Math.round(144 * 1.22));

    const landscape = computeHeroBookDimensions(144, 1.25);
    expect(landscape.width / landscape.height).toBeCloseTo(1.25, 1);
    expect(landscape.width).toBeGreaterThan(landscape.height);
  });

  it('clamps extreme aspect ratios to [0.5, 1.25]', () => {
    const ultraTall = computeHeroBookDimensions(144, 0.2);
    expect(ultraTall.width / ultraTall.height).toBeCloseTo(0.5, 1);

    const ultraWide = computeHeroBookDimensions(144, 3.0);
    expect(ultraWide.width / ultraWide.height).toBeCloseTo(1.25, 1);
  });
});

describe('cover aspect ratio cache', () => {
  const originalImage = globalThis.Image;

  afterEach(() => {
    clearCoverAspectRatioCache();
    globalThis.Image = originalImage;
    vi.restoreAllMocks();
  });

  it('records, retrieves, and clears cover aspect ratios', () => {
    expect(recordCoverImageDimensions('', 200, 300)).toBeNull();
    expect(recordCoverImageDimensions('blob:invalid', 1, 1)).toBeNull();
    expect(recordCoverImageDimensions('blob:valid', 300, 400)).toBeCloseTo(
      0.75,
      5,
    );
    expect(getCachedCoverAspectRatio('blob:valid')).toBeCloseTo(0.75, 5);

    clearCoverAspectRatioCache();
    expect(getCachedCoverAspectRatio('blob:valid')).toBeNull();
  });

  it('measures cover aspect ratio via Image and deduplicates concurrent requests', async () => {
    const instances: Array<{
      crossOrigin: string;
      src: string;
      naturalWidth: number;
      naturalHeight: number;
      onload: (() => void) | null;
      onerror: (() => void) | null;
    }> = [];

    class MockImage {
      crossOrigin = '';
      src = '';
      naturalWidth = 400;
      naturalHeight = 500;
      onload: (() => void) | null = null;
      onerror: (() => void) | null = null;
      constructor() {
        instances.push(this);
      }
    }

    globalThis.Image = MockImage as unknown as typeof Image;

    const p1 = measureCoverAspectRatio('blob:cover-1');
    const p2 = measureCoverAspectRatio('blob:cover-1');
    expect(instances).toHaveLength(1);
    expect(instances[0]?.crossOrigin).toBe('anonymous');

    instances[0]?.onload?.();
    const [r1, r2] = await Promise.all([p1, p2]);
    expect(r1).toBeCloseTo(0.8, 5);
    expect(r2).toBeCloseTo(0.8, 5);
    expect(getCachedCoverAspectRatio('blob:cover-1')).toBeCloseTo(0.8, 5);

    // Subsequent call returns cached value without creating another Image
    const r3 = await measureCoverAspectRatio('blob:cover-1');
    expect(r3).toBeCloseTo(0.8, 5);
    expect(instances).toHaveLength(1);
  });
});
