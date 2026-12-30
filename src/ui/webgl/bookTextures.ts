import * as THREE from 'three';
import { DEFAULT_THEME_ID, type ThemeId } from '../../domain/themes';
import {
  type Book3DPalette,
  COVER_ASPECT_CROP_TOLERANCE,
  formatSpineAuthor,
  recordCoverImageDimensions,
} from '../components/book3dAppearance';
import {
  type WebGLThemePreset,
  getWebGLThemePreset,
} from './webglThemePresets';

export interface BookTextureInput {
  readonly title: string;
  readonly authors: readonly string[];
  readonly publishedYear?: number | null;
  readonly pageCount?: number | null;
  readonly resolvedCoverUrl: string | null;
  readonly palette: Book3DPalette;
  readonly width: number;
  readonly height: number;
  readonly depth: number;
  readonly tone: 'dark' | 'light';
  readonly themeId?: ThemeId;
}

export interface BookTextureBundle {
  readonly coverMap: THREE.Texture;
  readonly spineColorMap: THREE.CanvasTexture;
  readonly spineMetalnessMap: THREE.CanvasTexture;
  readonly backCoverMap: THREE.CanvasTexture;
  readonly coverLoaded: boolean;
}

interface CacheEntry {
  bundle: BookTextureBundle;
  readonly callbacks: Set<(bundle: BookTextureBundle) => void>;
  disposed: boolean;
}

function createCanvas(width: number, height: number): HTMLCanvasElement {
  if (typeof document !== 'undefined') {
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    return canvas;
  }
  return { width, height } as unknown as HTMLCanvasElement;
}

function get2DContext(
  canvas: HTMLCanvasElement,
): CanvasRenderingContext2D | null {
  if (typeof canvas.getContext !== 'function') {
    return null;
  }
  try {
    return canvas.getContext('2d');
  } catch {
    return null;
  }
}

function clampAnisotropy(
  maxAnisotropy: number,
  presetCap: number,
): number {
  if (!Number.isFinite(maxAnisotropy) || maxAnisotropy < 1) {
    return 1;
  }
  return Math.min(presetCap, maxAnisotropy);
}

function applyTextureSampling(
  texture: THREE.CanvasTexture,
  preset: WebGLThemePreset,
  anisotropy: number,
): void {
  texture.generateMipmaps = preset.generateMipmaps;
  texture.minFilter = preset.textureMinFilter;
  texture.magFilter = preset.textureMagFilter;
  texture.anisotropy = Math.min(preset.maxAnisotropy, anisotropy);
  texture.needsUpdate = true;
}

function truncateTextToFit(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
): string {
  if (maxWidth <= 0) {
    return '';
  }
  if (ctx.measureText(text).width <= maxWidth) {
    return text;
  }
  const ellipsis = '…';
  let lo = 0;
  let hi = text.length;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    const candidate = `${text.slice(0, mid).trimEnd()}${ellipsis}`;
    if (ctx.measureText(candidate).width <= maxWidth) {
      lo = mid;
    } else {
      hi = mid - 1;
    }
  }
  return lo > 0 ? `${text.slice(0, lo).trimEnd()}${ellipsis}` : ellipsis;
}

function wrapTextLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxLines: number,
): string[] {
  const words = text.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) {
    return [];
  }

  const lines: string[] = [];
  let current = '';

  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (ctx.measureText(candidate).width <= maxWidth || !current) {
      current = candidate;
    } else {
      lines.push(current);
      current = word;
      if (lines.length === maxLines - 1) {
        break;
      }
    }
  }

  const consumedWords = lines.join(' ').split(/\s+/).filter(Boolean).length;
  const remainingWords = words.slice(consumedWords);
  if (remainingWords.length > 0) {
    const lastLine = remainingWords.join(' ');
    lines.push(truncateTextToFit(ctx, lastLine, maxWidth));
  } else if (current && lines.length < maxLines) {
    lines.push(truncateTextToFit(ctx, current, maxWidth));
  }

  return lines.slice(0, maxLines);
}

function computeTextCoverCanvasSize(
  width: number,
  height: number,
): { readonly w: number; readonly h: number } {
  const safeW = Math.max(1, width);
  const safeH = Math.max(1, height);
  const scale = Math.max(5, 640 / safeW, 640 / safeH);
  let w = Math.round(safeW * scale);
  let h = Math.round(safeH * scale);
  const maxDim = 1536;
  if (Math.max(w, h) > maxDim) {
    const down = maxDim / Math.max(w, h);
    w = Math.max(1, Math.round(w * down));
    h = Math.max(1, Math.round(h * down));
  }
  return { w, h };
}

function createFallbackCoverTexture(
  input: BookTextureInput,
  preset: WebGLThemePreset,
  anisotropy: number,
): THREE.CanvasTexture {
  const { w, h } = computeTextCoverCanvasSize(input.width, input.height);
  const canvas = createCanvas(w, h);
  const ctx = get2DContext(canvas);

  if (ctx) {
    const grad = ctx.createLinearGradient(0, 0, w, h);
    grad.addColorStop(0, input.palette.spineBg);
    grad.addColorStop(1, input.palette.backCoverBg);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);

    // Subtle hinge shadow on left edge
    const hingeGrad = ctx.createLinearGradient(0, 0, w * 0.08, 0);
    hingeGrad.addColorStop(0, 'rgba(0, 0, 0, 0.34)');
    hingeGrad.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = hingeGrad;
    ctx.fillRect(0, 0, w * 0.08, h);

    // Decorative outer frame
    const pad = Math.round(w * 0.085);
    ctx.strokeStyle = input.palette.spineAccent;
    ctx.globalAlpha = 0.55;
    ctx.lineWidth = Math.max(2, Math.round(w * 0.008));
    ctx.strokeRect(pad, pad, w - pad * 2, h - pad * 2);
    ctx.globalAlpha = 1;

    // Accent rule above title
    const ruleW = Math.round(w * 0.24);
    ctx.fillStyle = input.palette.spineAccent;
    ctx.fillRect(
      Math.round((w - ruleW) / 2),
      Math.round(h * 0.21),
      ruleW,
      Math.max(2, Math.round(h * 0.006)),
    );

    // Title
    const titleSize = Math.max(20, Math.round(w * 0.095));
    ctx.font = `700 ${titleSize}px ${preset.displayFontFamily}`;
    ctx.fillStyle = input.palette.spineText;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    const titleLines = wrapTextLines(ctx, input.title, w * 0.72, 4);
    const lineHeight = Math.round(titleSize * 1.24);
    let y = Math.round(h * 0.26);
    for (const line of titleLines) {
      ctx.fillText(line, w / 2, y);
      y += lineHeight;
    }

    // Author
    const authorText = input.authors.join(', ').trim();
    if (authorText) {
      const authorSize = Math.max(13, Math.round(w * 0.056));
      ctx.font = `500 ${authorSize}px ${preset.bodyFontFamily}`;
      ctx.fillStyle = input.palette.spineMuted;
      const authorLines = wrapTextLines(ctx, authorText, w * 0.68, 2);
      let ay = Math.round(h * 0.74);
      for (const line of authorLines) {
        ctx.fillText(line, w / 2, ay);
        ay += Math.round(authorSize * 1.3);
      }
    }

    // Year footer
    if (input.publishedYear) {
      const yearSize = Math.max(11, Math.round(w * 0.044));
      ctx.font = `600 ${yearSize}px ${preset.bodyFontFamily}`;
      ctx.fillStyle = input.palette.spineAccent;
      ctx.fillText(String(input.publishedYear), w / 2, Math.round(h * 0.86));
    }
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  applyTextureSampling(texture, preset, anisotropy);
  return texture;
}

function createSpineTextures(
  input: BookTextureInput,
  preset: WebGLThemePreset,
  anisotropy: number,
): {
  readonly spineColorMap: THREE.CanvasTexture;
  readonly spineMetalnessMap: THREE.CanvasTexture;
} {
  const w = Math.min(384, Math.max(192, Math.round(input.depth * 6)));
  const h = Math.min(1536, Math.max(768, Math.round(input.height * 6)));

  const colorCanvas = createCanvas(w, h);
  const colorCtx = get2DContext(colorCanvas);

  const metalCanvas = createCanvas(w, h);
  const metalCtx = get2DContext(metalCanvas);

  const topBandY = Math.round(h * 0.055);
  const bottomBandY = Math.round(h * 0.925);
  const bandHeight = Math.max(5, Math.round(h * 0.016));
  const thinRuleHeight = Math.max(2, Math.round(h * 0.005));

  if (colorCtx) {
    colorCtx.fillStyle = input.palette.spineBg;
    colorCtx.fillRect(0, 0, w, h);

    // Subtle cylindrical curvature & French-groove crease shading along left/right edges
    const edgeGrad = colorCtx.createLinearGradient(0, 0, w, 0);
    edgeGrad.addColorStop(0, 'rgba(0, 0, 0, 0.34)');
    edgeGrad.addColorStop(0.12, 'rgba(0, 0, 0, 0.08)');
    edgeGrad.addColorStop(0.35, 'rgba(255, 255, 255, 0.06)');
    edgeGrad.addColorStop(0.65, 'rgba(255, 255, 255, 0.02)');
    edgeGrad.addColorStop(0.88, 'rgba(0, 0, 0, 0.08)');
    edgeGrad.addColorStop(1, 'rgba(0, 0, 0, 0.34)');
    colorCtx.fillStyle = edgeGrad;
    colorCtx.fillRect(0, 0, w, h);

    // Top & bottom gold/accent bands
    colorCtx.fillStyle = input.palette.spineAccent;
    colorCtx.fillRect(0, topBandY, w, bandHeight);
    colorCtx.fillRect(
      0,
      topBandY + bandHeight + Math.max(3, Math.round(h * 0.008)),
      w,
      thinRuleHeight,
    );
    colorCtx.fillRect(0, bottomBandY, w, bandHeight);
    colorCtx.fillRect(
      0,
      bottomBandY - Math.max(3, Math.round(h * 0.008)) - thinRuleHeight,
      w,
      thinRuleHeight,
    );

    // Vertical spine typography (reads top-to-bottom)
    colorCtx.save();
    colorCtx.translate(w / 2, h / 2);
    colorCtx.rotate(Math.PI / 2);

    const innerSpan = h * 0.74;
    const leftEdge = -innerSpan / 2;
    const rightEdge = innerSpan / 2;

    const showYear =
      input.height >= 160 &&
      input.depth >= 24 &&
      typeof input.publishedYear === 'number' &&
      Number.isFinite(input.publishedYear);

    const spineAuthor = formatSpineAuthor(input.authors);

    const titleFontSize = Math.max(36, Math.min(Math.round(w * 0.42), 84));
    const authorFontSize = Math.max(26, Math.min(Math.round(w * 0.28), 54));
    const yearFontSize = Math.max(24, Math.min(Math.round(w * 0.24), 46));
    const textGap = Math.max(24, Math.round(h * 0.03));

    let reservedRight = 0;
    if (showYear) {
      colorCtx.font = `600 ${yearFontSize}px ${preset.bodyFontFamily}`;
      const yearStr = String(input.publishedYear);
      const yearWidth = colorCtx.measureText(yearStr).width;
      reservedRight = yearWidth + textGap;
      colorCtx.fillStyle = input.palette.spineAccent;
      colorCtx.textAlign = 'right';
      colorCtx.textBaseline = 'middle';
      colorCtx.fillText(yearStr, rightEdge, 0);
    }

    let authorReserved = 0;
    let authorStr = '';
    if (spineAuthor) {
      colorCtx.font = `500 ${authorFontSize}px ${preset.bodyFontFamily}`;
      authorStr = truncateTextToFit(colorCtx, spineAuthor, innerSpan * 0.3);
      authorReserved = colorCtx.measureText(authorStr).width + textGap;
    }

    const titleMaxWidth = Math.max(
      80,
      innerSpan - reservedRight - authorReserved,
    );
    colorCtx.font = `700 ${titleFontSize}px ${preset.displayFontFamily}`;
    const titleStr = truncateTextToFit(colorCtx, input.title, titleMaxWidth);

    colorCtx.fillStyle = input.palette.spineText;
    colorCtx.textAlign = 'left';
    colorCtx.textBaseline = 'middle';
    colorCtx.fillText(titleStr, leftEdge, 0);

    if (authorStr) {
      colorCtx.font = `500 ${authorFontSize}px ${preset.bodyFontFamily}`;
      colorCtx.fillStyle = input.palette.spineMuted;
      colorCtx.textAlign = 'right';
      colorCtx.textBaseline = 'middle';
      colorCtx.fillText(authorStr, rightEdge - reservedRight, 0);
    }

    colorCtx.restore();
  }

  if (metalCtx) {
    // Black = matte cloth (0 metalness), White = metallic foil bands (1.0 metalness)
    metalCtx.fillStyle = '#000000';
    metalCtx.fillRect(0, 0, w, h);

    metalCtx.fillStyle = '#ffffff';
    metalCtx.fillRect(0, topBandY, w, bandHeight);
    metalCtx.fillRect(
      0,
      topBandY + bandHeight + Math.max(3, Math.round(h * 0.008)),
      w,
      thinRuleHeight,
    );
    metalCtx.fillRect(0, bottomBandY, w, bandHeight);
    metalCtx.fillRect(
      0,
      bottomBandY - Math.max(3, Math.round(h * 0.008)) - thinRuleHeight,
      w,
      thinRuleHeight,
    );
  }

  const spineColorMap = new THREE.CanvasTexture(colorCanvas);
  spineColorMap.colorSpace = THREE.SRGBColorSpace;
  applyTextureSampling(spineColorMap, preset, anisotropy);

  const spineMetalnessMap = new THREE.CanvasTexture(metalCanvas);
  spineMetalnessMap.colorSpace = THREE.NoColorSpace;
  applyTextureSampling(spineMetalnessMap, preset, anisotropy);

  return { spineColorMap, spineMetalnessMap };
}

function createBackCoverTexture(
  input: BookTextureInput,
  preset: WebGLThemePreset,
  anisotropy: number,
): THREE.CanvasTexture {
  const { w, h } = computeTextCoverCanvasSize(input.width, input.height);
  const canvas = createCanvas(w, h);
  const ctx = get2DContext(canvas);

  if (ctx) {
    ctx.fillStyle = input.palette.backCoverBg;
    ctx.fillRect(0, 0, w, h);

    // Subtle hinge crease shadow on the right edge (spine meets right edge of back cover)
    const hingeGrad = ctx.createLinearGradient(w * 0.88, 0, w, 0);
    hingeGrad.addColorStop(0, 'rgba(0, 0, 0, 0)');
    hingeGrad.addColorStop(0.7, 'rgba(0, 0, 0, 0.14)');
    hingeGrad.addColorStop(1, 'rgba(0, 0, 0, 0.34)');
    ctx.fillStyle = hingeGrad;
    ctx.fillRect(w * 0.88, 0, w * 0.12, h);

    const marginX = Math.round(w * 0.12);
    const maxTextW = w - marginX * 2;

    // Accent rule near top
    ctx.fillStyle = input.palette.spineAccent;
    ctx.fillRect(
      marginX,
      Math.round(h * 0.14),
      Math.round(w * 0.2),
      Math.max(2, Math.round(h * 0.006)),
    );

    // Title
    const titleSize = Math.max(18, Math.round(w * 0.075));
    ctx.font = `700 ${titleSize}px ${preset.displayFontFamily}`;
    ctx.fillStyle = input.palette.spineText;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    const titleLines = wrapTextLines(ctx, input.title, maxTextW, 4);
    let y = Math.round(h * 0.19);
    for (const line of titleLines) {
      ctx.fillText(line, marginX, y);
      y += Math.round(titleSize * 1.25);
    }

    // Authors
    const authorsStr = input.authors.join(', ').trim();
    if (authorsStr) {
      const authorSize = Math.max(13, Math.round(w * 0.05));
      ctx.font = `500 ${authorSize}px ${preset.bodyFontFamily}`;
      ctx.fillStyle = input.palette.spineMuted;
      const authorLines = wrapTextLines(ctx, authorsStr, maxTextW, 2);
      y += Math.round(h * 0.03);
      for (const line of authorLines) {
        ctx.fillText(line, marginX, y);
        y += Math.round(authorSize * 1.3);
      }
    }

    // Metadata (year / pages)
    const metaParts: string[] = [];
    if (input.publishedYear) {
      metaParts.push(String(input.publishedYear));
    }
    if (input.pageCount && input.pageCount > 0) {
      metaParts.push(`${input.pageCount} pages`);
    }
    if (metaParts.length > 0) {
      const metaSize = Math.max(11, Math.round(w * 0.04));
      ctx.font = `500 ${metaSize}px ${preset.bodyFontFamily}`;
      ctx.fillStyle = input.palette.spineMuted;
      ctx.fillText(metaParts.join(' · '), marginX, Math.round(h * 0.78));
    }

    // BOOKCASE mark
    const markSize = Math.max(10, Math.round(w * 0.036));
    ctx.font = `700 ${markSize}px ${preset.bodyFontFamily}`;
    ctx.fillStyle = input.palette.spineAccent;
    ctx.globalAlpha = 0.85;
    ctx.fillText('BOOKCASE', marginX, Math.round(h * 0.86));
    ctx.globalAlpha = 1;
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  applyTextureSampling(texture, preset, anisotropy);
  return texture;
}

function buildCacheKey(input: BookTextureInput): string {
  return JSON.stringify([
    input.themeId ?? DEFAULT_THEME_ID,
    input.title,
    input.authors,
    input.publishedYear ?? null,
    input.pageCount ?? null,
    input.resolvedCoverUrl ?? '',
    input.palette.spineBg,
    input.palette.spineAccent,
    input.palette.spineText,
    input.palette.backCoverBg,
    Math.round(input.width),
    Math.round(input.height),
    Math.round(input.depth),
    input.tone,
  ]);
}

function disposeBundle(bundle: BookTextureBundle): void {
  bundle.coverMap.dispose();
  bundle.spineColorMap.dispose();
  bundle.spineMetalnessMap.dispose();
  bundle.backCoverMap.dispose();
}

export class BookTextureCache {
  private readonly maxEntries: number;
  private readonly entries = new Map<string, CacheEntry>();
  private disposed = false;

  constructor(maxEntries = 36) {
    this.maxEntries = Math.max(1, maxEntries);
  }

  acquire(
    input: BookTextureInput,
    maxAnisotropy: number,
    onCoverReady: (bundle: BookTextureBundle) => void,
  ): BookTextureBundle {
    const key = buildCacheKey(input);
    const preset = getWebGLThemePreset(input.themeId ?? DEFAULT_THEME_ID);
    const anisotropy = clampAnisotropy(maxAnisotropy, preset.maxAnisotropy);

    const existing = this.entries.get(key);
    if (existing) {
      // Refresh LRU order
      this.entries.delete(key);
      this.entries.set(key, existing);
      if (!existing.bundle.coverLoaded && input.resolvedCoverUrl) {
        existing.callbacks.add(onCoverReady);
      }
      return existing.bundle;
    }

    const fallbackCover = createFallbackCoverTexture(input, preset, anisotropy);
    const { spineColorMap, spineMetalnessMap } = createSpineTextures(
      input,
      preset,
      anisotropy,
    );
    const backCoverMap = createBackCoverTexture(input, preset, anisotropy);

    const entry: CacheEntry = {
      bundle: {
        coverMap: fallbackCover,
        spineColorMap,
        spineMetalnessMap,
        backCoverMap,
        coverLoaded: false,
      },
      callbacks: new Set(),
      disposed: false,
    };

    if (input.resolvedCoverUrl) {
      entry.callbacks.add(onCoverReady);
    }

    this.entries.set(key, entry);
    this.evictIfNeeded();

    if (input.resolvedCoverUrl && typeof Image !== 'undefined') {
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.onload = () => {
        if (this.disposed || entry.disposed) {
          return;
        }
        const safeWidth = Math.max(1, input.width);
        const safeHeight = Math.max(1, input.height);
        const maxTexDim = 1536;
        let targetW = Math.min(1024, Math.max(768, Math.round(safeWidth * 6)));
        let targetH = Math.max(
          1,
          Math.round(targetW * (safeHeight / safeWidth)),
        );
        if (targetH > maxTexDim) {
          targetH = maxTexDim;
          targetW = Math.max(1, Math.round(targetH * (safeWidth / safeHeight)));
        }
        const canvas = createCanvas(targetW, targetH);
        const ctx = get2DContext(canvas);

        const srcW = Math.max(1, img.naturalWidth || img.width || targetW);
        const srcH = Math.max(1, img.naturalHeight || img.height || targetH);
        if (
          input.resolvedCoverUrl &&
          ((img.naturalWidth > 1 && img.naturalHeight > 1) ||
            (img.width > 1 && img.height > 1))
        ) {
          recordCoverImageDimensions(input.resolvedCoverUrl, srcW, srcH);
        }

        if (ctx) {
          const srcAspect = srcW / srcH;
          const dstAspect = targetW / targetH;
          const aspectDiff = Math.abs(srcAspect - dstAspect) / dstAspect;

          let sx = 0;
          let sy = 0;
          let cropW = srcW;
          let cropH = srcH;

          if (aspectDiff > COVER_ASPECT_CROP_TOLERANCE) {
            if (srcAspect > dstAspect) {
              cropW = srcH * dstAspect;
              sx = (srcW - cropW) / 2;
            } else {
              cropH = srcW / dstAspect;
              sy = (srcH - cropH) / 2;
            }
          }

          ctx.imageSmoothingEnabled = true;
          ctx.imageSmoothingQuality = 'high';
          ctx.drawImage(img, sx, sy, cropW, cropH, 0, 0, targetW, targetH);

          // Subtle left-edge French-groove binding crease
          const creaseWidth = targetW * 0.065;
          const creaseGrad = ctx.createLinearGradient(0, 0, creaseWidth, 0);
          creaseGrad.addColorStop(0, 'rgba(0, 0, 0, 0.28)');
          creaseGrad.addColorStop(0.45, 'rgba(0, 0, 0, 0.08)');
          creaseGrad.addColorStop(0.8, 'rgba(255, 255, 255, 0.06)');
          creaseGrad.addColorStop(1, 'rgba(0, 0, 0, 0)');
          ctx.fillStyle = creaseGrad;
          ctx.fillRect(0, 0, creaseWidth, targetH);
        }

        const loadedTexture = new THREE.CanvasTexture(canvas);
        loadedTexture.colorSpace = THREE.SRGBColorSpace;
        applyTextureSampling(loadedTexture, preset, anisotropy);

        const previousCover = entry.bundle.coverMap;
        entry.bundle = {
          ...entry.bundle,
          coverMap: loadedTexture,
          coverLoaded: true,
        };

        const pending = Array.from(entry.callbacks);
        entry.callbacks.clear();
        for (const cb of pending) {
          cb(entry.bundle);
        }

        previousCover.dispose();
      };
      img.onerror = () => {
        entry.callbacks.clear();
      };
      img.src = input.resolvedCoverUrl;
    }

    return entry.bundle;
  }

  private evictIfNeeded(): void {
    while (this.entries.size > this.maxEntries) {
      const oldestKey = this.entries.keys().next().value;
      if (oldestKey === undefined) {
        break;
      }
      const oldest = this.entries.get(oldestKey);
      this.entries.delete(oldestKey);
      if (oldest) {
        oldest.disposed = true;
        oldest.callbacks.clear();
        disposeBundle(oldest.bundle);
      }
    }
  }

  dispose(): void {
    this.disposed = true;
    for (const entry of this.entries.values()) {
      entry.disposed = true;
      entry.callbacks.clear();
      disposeBundle(entry.bundle);
    }
    this.entries.clear();
  }
}
