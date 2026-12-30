import { useEffect, useState } from 'react';

export const DEFAULT_BOOK_ASPECT_RATIO = 2 / 3;
export const MIN_BOOK_ASPECT_RATIO = 0.5;
export const MAX_BOOK_ASPECT_RATIO = 1.25;
export const COVER_ASPECT_CROP_TOLERANCE = 0.02;

export function clampBookAspectRatio(aspectRatio: number): number {
  return Math.min(
    MAX_BOOK_ASPECT_RATIO,
    Math.max(MIN_BOOK_ASPECT_RATIO, aspectRatio),
  );
}

export function computeHeroBookDimensions(
  baseWidth: number,
  coverAspectRatio: number | null | undefined,
): { readonly width: number; readonly height: number } {
  const safeBaseWidth = Math.max(24, Math.round(baseWidth));
  const defaultHeight = Math.round(safeBaseWidth / DEFAULT_BOOK_ASPECT_RATIO);

  if (
    typeof coverAspectRatio !== 'number' ||
    !Number.isFinite(coverAspectRatio) ||
    coverAspectRatio <= 0
  ) {
    return { width: safeBaseWidth, height: defaultHeight };
  }

  const ratio = clampBookAspectRatio(coverAspectRatio);
  const targetArea = safeBaseWidth * defaultHeight;
  let width = Math.sqrt(targetArea * ratio);
  let height = Math.sqrt(targetArea / ratio);

  const scaleDown = Math.min(
    1,
    (safeBaseWidth * 1.22) / width,
    (defaultHeight * 1.12) / height,
  );
  width *= scaleDown;
  height *= scaleDown;

  return {
    width: Math.max(24, Math.round(width)),
    height: Math.max(36, Math.round(height)),
  };
}

export interface FallbackBookPalette {
  readonly gradientClass: string;
  readonly spineBg: string;
  readonly spineText: string;
  readonly spineMuted: string;
  readonly spineAccent: string;
  readonly backCoverBg: string;
}

export interface Book3DPalette {
  readonly spineBg: string;
  readonly spineText: string;
  readonly spineMuted: string;
  readonly spineAccent: string;
  readonly backCoverBg: string;
  readonly isDarkSpine: boolean;
  readonly source: 'cover-sampled' | 'fallback';
}

export const FALLBACK_BOOK_PALETTES: readonly FallbackBookPalette[] = [
  {
    gradientClass: 'from-indigo-900 via-slate-900 to-indigo-950',
    spineBg: '#1e1b4b',
    spineText: '#f8fafc',
    spineMuted: 'rgba(248, 250, 252, 0.74)',
    spineAccent: '#818cf8',
    backCoverBg: '#17153b',
  },
  {
    gradientClass: 'from-emerald-900 via-teal-950 to-slate-950',
    spineBg: '#064e3b',
    spineText: '#f8fafc',
    spineMuted: 'rgba(248, 250, 252, 0.74)',
    spineAccent: '#34d399',
    backCoverBg: '#04392b',
  },
  {
    gradientClass: 'from-rose-900 via-red-950 to-slate-950',
    spineBg: '#881337',
    spineText: '#f8fafc',
    spineMuted: 'rgba(248, 250, 252, 0.74)',
    spineAccent: '#fb7185',
    backCoverBg: '#630d28',
  },
  {
    gradientClass: 'from-amber-800 via-orange-950 to-stone-950',
    spineBg: '#78350f',
    spineText: '#f8fafc',
    spineMuted: 'rgba(248, 250, 252, 0.74)',
    spineAccent: '#fbbf24',
    backCoverBg: '#57260a',
  },
  {
    gradientClass: 'from-cyan-900 via-sky-950 to-slate-950',
    spineBg: '#164e63',
    spineText: '#f8fafc',
    spineMuted: 'rgba(248, 250, 252, 0.74)',
    spineAccent: '#38bdf8',
    backCoverBg: '#103949',
  },
  {
    gradientClass: 'from-purple-900 via-fuchsia-950 to-slate-950',
    spineBg: '#581c87',
    spineText: '#f8fafc',
    spineMuted: 'rgba(248, 250, 252, 0.74)',
    spineAccent: '#e879f9',
    backCoverBg: '#3f1361',
  },
  {
    gradientClass: 'from-teal-900 via-emerald-950 to-slate-950',
    spineBg: '#134e4a',
    spineText: '#f8fafc',
    spineMuted: 'rgba(248, 250, 252, 0.74)',
    spineAccent: '#2dd4bf',
    backCoverBg: '#0d3734',
  },
  {
    gradientClass: 'from-blue-900 via-indigo-950 to-slate-950',
    spineBg: '#1e3a8a',
    spineText: '#f8fafc',
    spineMuted: 'rgba(248, 250, 252, 0.74)',
    spineAccent: '#60a5fa',
    backCoverBg: '#152964',
  },
] as const;

function hashTitle(title: string): number {
  let hash = 0;
  for (let i = 0; i < title.length; i += 1) {
    hash = (hash * 31 + title.charCodeAt(i)) | 0;
  }
  return Math.abs(hash);
}

export function pickFallbackBookPalette(title: string): FallbackBookPalette {
  const index = hashTitle(title) % FALLBACK_BOOK_PALETTES.length;
  return FALLBACK_BOOK_PALETTES[index] ?? FALLBACK_BOOK_PALETTES[0];
}

export function deriveFallbackBookPalette(title: string): Book3DPalette {
  const palette = pickFallbackBookPalette(title);
  return {
    spineBg: palette.spineBg,
    spineText: palette.spineText,
    spineMuted: palette.spineMuted,
    spineAccent: palette.spineAccent,
    backCoverBg: palette.backCoverBg,
    isDarkSpine: true,
    source: 'fallback',
  };
}

export function computeBookSpineDepth(
  pageCount: number | null | undefined,
  width: number,
  title: string,
): number {
  let ratio: number;
  if (typeof pageCount === 'number' && Number.isFinite(pageCount) && pageCount > 0) {
    const clampedPages = Math.min(1100, Math.max(60, pageCount));
    const t = (clampedPages - 60) / (1100 - 60);
    ratio = 0.15 + t * 0.21;
  } else {
    const bucket = hashTitle(title) % 7;
    ratio = 0.2 + (bucket / 6) * 0.06;
  }

  return Math.max(14, Math.round((width * ratio) / 2) * 2);
}

interface Rgb {
  readonly r: number;
  readonly g: number;
  readonly b: number;
}

interface ColorBucket {
  weight: number;
  count: number;
  rSum: number;
  gSum: number;
  bSum: number;
}

function rgbToHex({ r, g, b }: Rgb): string {
  const clamp = (n: number) => Math.max(0, Math.min(255, Math.round(n)));
  const toHex = (n: number) => clamp(n).toString(16).padStart(2, '0');
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
}

function mixRgb(a: Rgb, b: Rgb, amountB: number): Rgb {
  const t = Math.max(0, Math.min(1, amountB));
  return {
    r: a.r * (1 - t) + b.r * t,
    g: a.g * (1 - t) + b.g * t,
    b: a.b * (1 - t) + b.b * t,
  };
}

function linearizeChannel(channel255: number): number {
  const c = channel255 / 255;
  return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
}

function relativeLuminance({ r, g, b }: Rgb): number {
  return (
    0.2126 * linearizeChannel(r) +
    0.7152 * linearizeChannel(g) +
    0.0722 * linearizeChannel(b)
  );
}

function colorDistance(a: Rgb, b: Rgb): number {
  const dr = a.r - b.r;
  const dg = a.g - b.g;
  const db = a.b - b.b;
  return Math.sqrt(dr * dr + dg * dg + db * db);
}

function saturationOf({ r, g, b }: Rgb): number {
  const max = Math.max(r, g, b) / 255;
  const min = Math.min(r, g, b) / 255;
  if (max === min) {
    return 0;
  }
  const l = (max + min) / 2;
  const d = max - min;
  return l > 0.5 ? d / (2 - max - min) : d / (max + min);
}

export function extractPaletteFromImageData(
  pixels: Uint8ClampedArray,
  width: number,
  height: number,
  fallbackTitle: string,
): Book3DPalette {
  if (width <= 0 || height <= 0 || pixels.length < width * height * 4) {
    return deriveFallbackBookPalette(fallbackTitle);
  }

  const edgeStartX = width >= 8 ? 1 : 0;
  const edgeEndX = Math.max(edgeStartX, Math.floor(width * 0.12));
  const yStart = Math.floor(height * 0.08);
  const yEnd = Math.max(yStart, Math.ceil(height * 0.92) - 1);

  const edgeBuckets = new Map<number, ColorBucket>();

  for (let y = yStart; y <= yEnd; y += 1) {
    for (let x = edgeStartX; x <= edgeEndX; x += 1) {
      const idx = (y * width + x) * 4;
      const a = pixels[idx + 3] ?? 0;
      if (a < 128) {
        continue;
      }
      const r = pixels[idx] ?? 0;
      const g = pixels[idx + 1] ?? 0;
      const b = pixels[idx + 2] ?? 0;
      const key = ((r >> 4) << 8) | ((g >> 4) << 4) | (b >> 4);
      const hingeWeight = 1 + (edgeEndX - x) * 0.35;

      const existing = edgeBuckets.get(key);
      if (existing) {
        existing.weight += hingeWeight;
        existing.count += 1;
        existing.rSum += r * hingeWeight;
        existing.gSum += g * hingeWeight;
        existing.bSum += b * hingeWeight;
      } else {
        edgeBuckets.set(key, {
          weight: hingeWeight,
          count: 1,
          rSum: r * hingeWeight,
          gSum: g * hingeWeight,
          bSum: b * hingeWeight,
        });
      }
    }
  }

  let bestEdge: ColorBucket | null = null;
  for (const bucket of edgeBuckets.values()) {
    if (!bestEdge || bucket.weight > bestEdge.weight) {
      bestEdge = bucket;
    }
  }

  if (!bestEdge || bestEdge.weight <= 0) {
    return deriveFallbackBookPalette(fallbackTitle);
  }

  const spineRgb: Rgb = {
    r: bestEdge.rSum / bestEdge.weight,
    g: bestEdge.gSum / bestEdge.weight,
    b: bestEdge.bSum / bestEdge.weight,
  };

  // Sample interior region for an accent color
  const intStartX = Math.floor(width * 0.2);
  const intEndX = Math.max(intStartX, Math.ceil(width * 0.85) - 1);
  const intStartY = Math.floor(height * 0.12);
  const intEndY = Math.max(intStartY, Math.ceil(height * 0.88) - 1);

  const interiorBuckets = new Map<number, ColorBucket>();

  for (let y = intStartY; y <= intEndY; y += 1) {
    for (let x = intStartX; x <= intEndX; x += 1) {
      const idx = (y * width + x) * 4;
      const a = pixels[idx + 3] ?? 0;
      if (a < 128) {
        continue;
      }
      const r = pixels[idx] ?? 0;
      const g = pixels[idx + 1] ?? 0;
      const b = pixels[idx + 2] ?? 0;
      const key = ((r >> 4) << 8) | ((g >> 4) << 4) | (b >> 4);
      const existing = interiorBuckets.get(key);
      if (existing) {
        existing.weight += 1;
        existing.count += 1;
        existing.rSum += r;
        existing.gSum += g;
        existing.bSum += b;
      } else {
        interiorBuckets.set(key, {
          weight: 1,
          count: 1,
          rSum: r,
          gSum: g,
          bSum: b,
        });
      }
    }
  }

  let bestAccentRgb: Rgb | null = null;
  let bestAccentScore = 0;

  for (const bucket of interiorBuckets.values()) {
    const candidate: Rgb = {
      r: bucket.rSum / bucket.count,
      g: bucket.gSum / bucket.count,
      b: bucket.bSum / bucket.count,
    };
    const dist = colorDistance(candidate, spineRgb);
    if (dist <= 35) {
      continue;
    }
    const sat = saturationOf(candidate);
    const score = (0.15 + sat) * dist * Math.log2(bucket.count + 1);
    if (score > bestAccentScore) {
      bestAccentScore = score;
      bestAccentRgb = candidate;
    }
  }

  const luminance = relativeLuminance(spineRgb);
  const isDarkSpine = luminance < 0.34;

  const accentRgb =
    bestAccentRgb ??
    (isDarkSpine
      ? mixRgb(spineRgb, { r: 248, g: 250, b: 252 }, 0.32)
      : mixRgb(spineRgb, { r: 15, g: 23, b: 42 }, 0.28));

  const backCoverRgb = isDarkSpine
    ? mixRgb(spineRgb, { r: 15, g: 23, b: 42 }, 0.12)
    : mixRgb(spineRgb, { r: 203, g: 213, b: 225 }, 0.08);

  return {
    spineBg: rgbToHex(spineRgb),
    spineText: isDarkSpine ? '#f8fafc' : '#0f172a',
    spineMuted: isDarkSpine
      ? 'rgba(248, 250, 252, 0.74)'
      : 'rgba(15, 23, 42, 0.68)',
    spineAccent: rgbToHex(accentRgb),
    backCoverBg: rgbToHex(backCoverRgb),
    isDarkSpine,
    source: 'cover-sampled',
  };
}

const SAMPLE_WIDTH = 24;
const SAMPLE_HEIGHT = 36;
const paletteCache = new Map<string, Book3DPalette>();
const coverAspectRatioCache = new Map<string, number>();
const inFlightAspectRatios = new Map<string, Promise<number | null>>();

export function recordCoverImageDimensions(
  imageUrl: string,
  width: number,
  height: number,
): number | null {
  const trimmed = imageUrl.trim();
  if (
    !trimmed ||
    !Number.isFinite(width) ||
    !Number.isFinite(height) ||
    width <= 1 ||
    height <= 1
  ) {
    return null;
  }
  const ratio = width / height;
  coverAspectRatioCache.set(trimmed, ratio);
  return ratio;
}

export function getCachedCoverAspectRatio(imageUrl: string): number | null {
  const trimmed = imageUrl.trim();
  if (!trimmed) {
    return null;
  }
  return coverAspectRatioCache.get(trimmed) ?? null;
}

export function clearCoverAspectRatioCache(): void {
  coverAspectRatioCache.clear();
  inFlightAspectRatios.clear();
}

export async function measureCoverAspectRatio(
  imageUrl: string,
): Promise<number | null> {
  const trimmed = imageUrl.trim();
  if (!trimmed) {
    return null;
  }

  const cached = coverAspectRatioCache.get(trimmed);
  if (cached !== undefined) {
    return cached;
  }

  const existingPromise = inFlightAspectRatios.get(trimmed);
  if (existingPromise) {
    return existingPromise;
  }

  if (typeof Image === 'undefined') {
    return null;
  }

  const promise = new Promise<number | null>((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      const w = img.naturalWidth || img.width;
      const h = img.naturalHeight || img.height;
      resolve(recordCoverImageDimensions(trimmed, w, h));
    };
    img.onerror = () => {
      resolve(null);
    };
    img.src = trimmed;
  }).finally(() => {
    inFlightAspectRatios.delete(trimmed);
  });

  inFlightAspectRatios.set(trimmed, promise);
  return promise;
}

export function clearBook3DPaletteCache(): void {
  paletteCache.clear();
}

export async function sampleCoverPaletteFromUrl(
  imageUrl: string,
  fallbackTitle: string,
): Promise<Book3DPalette> {
  const cached = paletteCache.get(imageUrl);
  if (cached) {
    return cached;
  }

  if (typeof document === 'undefined') {
    return deriveFallbackBookPalette(fallbackTitle);
  }

  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.crossOrigin = 'anonymous';
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Failed to load cover image'));
      el.src = imageUrl;
    });

    recordCoverImageDimensions(
      imageUrl,
      img.naturalWidth || img.width,
      img.naturalHeight || img.height,
    );

    const canvas = document.createElement('canvas');
    canvas.width = SAMPLE_WIDTH;
    canvas.height = SAMPLE_HEIGHT;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) {
      return deriveFallbackBookPalette(fallbackTitle);
    }

    ctx.drawImage(img, 0, 0, SAMPLE_WIDTH, SAMPLE_HEIGHT);
    const imageData = ctx.getImageData(0, 0, SAMPLE_WIDTH, SAMPLE_HEIGHT);
    const palette = extractPaletteFromImageData(
      imageData.data,
      SAMPLE_WIDTH,
      SAMPLE_HEIGHT,
      fallbackTitle,
    );
    paletteCache.set(imageUrl, palette);
    return palette;
  } catch {
    return deriveFallbackBookPalette(fallbackTitle);
  }
}

interface AsyncSampledPaletteState {
  readonly sourceUrl: string;
  readonly palette: Book3DPalette;
}

export function useBook3DPalette(
  resolvedUrl: string | null,
  title: string,
): Book3DPalette {
  const cached = resolvedUrl ? (paletteCache.get(resolvedUrl) ?? null) : null;
  const [sampled, setSampled] = useState<AsyncSampledPaletteState | null>(null);

  useEffect(() => {
    if (!resolvedUrl || cached) {
      return;
    }

    let cancelled = false;
    void sampleCoverPaletteFromUrl(resolvedUrl, title).then((palette) => {
      if (!cancelled) {
        setSampled({ sourceUrl: resolvedUrl, palette });
      }
    });

    return () => {
      cancelled = true;
    };
  }, [resolvedUrl, cached, title]);

  if (cached) {
    return cached;
  }

  if (resolvedUrl && sampled && sampled.sourceUrl === resolvedUrl) {
    return sampled.palette;
  }

  return deriveFallbackBookPalette(title);
}

interface AsyncCoverAspectState {
  readonly sourceUrl: string;
  readonly ratio: number | null;
}

export function useCoverAspectRatio(resolvedUrl: string | null): number | null {
  const cached = resolvedUrl ? getCachedCoverAspectRatio(resolvedUrl) : null;
  const [measured, setMeasured] = useState<AsyncCoverAspectState | null>(null);

  useEffect(() => {
    if (!resolvedUrl || cached !== null) {
      return;
    }

    let cancelled = false;
    void measureCoverAspectRatio(resolvedUrl).then((ratio) => {
      if (!cancelled) {
        setMeasured({ sourceUrl: resolvedUrl, ratio });
      }
    });

    return () => {
      cancelled = true;
    };
  }, [resolvedUrl, cached]);

  if (cached !== null) {
    return cached;
  }

  if (resolvedUrl && measured && measured.sourceUrl === resolvedUrl) {
    return measured.ratio;
  }

  return null;
}

export function formatSpineAuthor(authors: readonly string[]): string | null {
  if (authors.length === 0) {
    return null;
  }
  const first = authors[0]?.trim() ?? '';
  if (!first) {
    return null;
  }
  if (first.length <= 18) {
    return first;
  }
  const tokens = first.split(/\s+/);
  const last = tokens[tokens.length - 1];
  return last && last.length > 0 ? last : first;
}
