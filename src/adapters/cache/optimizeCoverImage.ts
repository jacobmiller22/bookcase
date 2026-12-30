export const COVER_MAX_WIDTH = 800;
export const COVER_MAX_HEIGHT = 1200;
export const COVER_ENCODE_QUALITY = 0.9;

export type CoverImageOptimizer = (rawBlob: Blob) => Promise<Blob | null>;

export interface TargetDimensions {
  readonly width: number;
  readonly height: number;
  readonly resized: boolean;
}

export function computeTargetDimensions(
  srcWidth: number,
  srcHeight: number,
  maxWidth = COVER_MAX_WIDTH,
  maxHeight = COVER_MAX_HEIGHT,
): TargetDimensions {
  if (
    !Number.isFinite(srcWidth) ||
    !Number.isFinite(srcHeight) ||
    srcWidth <= 0 ||
    srcHeight <= 0
  ) {
    return { width: 1, height: 1, resized: false };
  }

  const scale = Math.min(1, maxWidth / srcWidth, maxHeight / srcHeight);
  const width = Math.max(1, Math.round(srcWidth * scale));
  const height = Math.max(1, Math.round(srcHeight * scale));
  const resized = width < srcWidth || height < srcHeight;

  return { width, height, resized };
}

interface DecodedImage {
  readonly source: CanvasImageSource;
  readonly width: number;
  readonly height: number;
  readonly release: () => void;
}

async function decodeImageBlob(rawBlob: Blob): Promise<DecodedImage | null> {
  if (typeof globalThis.createImageBitmap === 'function') {
    const bitmap = await globalThis.createImageBitmap(rawBlob);
    return {
      source: bitmap,
      width: bitmap.width,
      height: bitmap.height,
      release: () => {
        bitmap.close();
      },
    };
  }

  if (
    typeof document !== 'undefined' &&
    typeof URL !== 'undefined' &&
    typeof URL.createObjectURL === 'function'
  ) {
    const objectUrl = URL.createObjectURL(rawBlob);
    try {
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const el = new Image();
        el.onload = () => resolve(el);
        el.onerror = () => reject(new Error('Failed to decode cover image'));
        el.src = objectUrl;
      });
      return {
        source: img,
        width: img.naturalWidth,
        height: img.naturalHeight,
        release: () => {
          URL.revokeObjectURL(objectUrl);
        },
      };
    } catch {
      URL.revokeObjectURL(objectUrl);
      return null;
    }
  }

  return null;
}

async function encodeCanvas(
  source: CanvasImageSource,
  width: number,
  height: number,
  mimeType: string,
  quality: number,
): Promise<Blob | null> {
  if (typeof OffscreenCanvas !== 'undefined') {
    const canvas = new OffscreenCanvas(width, height);
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      return null;
    }
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(source, 0, 0, width, height);
    return canvas.convertToBlob({ type: mimeType, quality });
  }

  if (typeof document !== 'undefined') {
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      return null;
    }
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(source, 0, 0, width, height);
    return new Promise<Blob | null>((resolve) => {
      canvas.toBlob((blob) => resolve(blob), mimeType, quality);
    });
  }

  return null;
}

/**
 * Downscales and re-encodes a fetched cover image on the client so only a
 * compact thumbnail (max 800x1200) is persisted in browser Cache Storage.
 *
 * Returns null for empty, undecodable, or 1x1 placeholder images.
 */
export async function optimizeCoverImage(
  rawBlob: Blob,
  options?: {
    readonly maxWidth?: number;
    readonly maxHeight?: number;
    readonly quality?: number;
  },
): Promise<Blob | null> {
  if (rawBlob.size === 0) {
    return null;
  }

  const maxWidth = options?.maxWidth ?? COVER_MAX_WIDTH;
  const maxHeight = options?.maxHeight ?? COVER_MAX_HEIGHT;
  const quality = options?.quality ?? COVER_ENCODE_QUALITY;

  let decoded: DecodedImage | null = null;
  try {
    decoded = await decodeImageBlob(rawBlob);
    if (!decoded) {
      return null;
    }

    // Reject invalid or 1x1 transparent placeholder images (e.g., missing Open Library covers).
    if (decoded.width <= 1 || decoded.height <= 1) {
      return null;
    }

    const { width, height, resized } = computeTargetDimensions(
      decoded.width,
      decoded.height,
      maxWidth,
      maxHeight,
    );

    // Try WebP first; Safari silently falls back to image/png when WebP encoding is unsupported,
    // so verify blob.type === 'image/webp' and fall back to compact JPEG if not.
    let encodedBlob = await encodeCanvas(
      decoded.source,
      width,
      height,
      'image/webp',
      quality,
    );

    if (!encodedBlob || encodedBlob.type !== 'image/webp') {
      encodedBlob = await encodeCanvas(
        decoded.source,
        width,
        height,
        'image/jpeg',
        quality,
      );
    }

    if (!encodedBlob || encodedBlob.size === 0) {
      return resized ? null : rawBlob;
    }

    if (resized) {
      return encodedBlob;
    }

    return encodedBlob.size < rawBlob.size ? encodedBlob : rawBlob;
  } catch {
    return null;
  } finally {
    decoded?.release();
  }
}
