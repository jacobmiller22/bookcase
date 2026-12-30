import { describe, it, expect, vi, afterEach } from 'vitest';
import {
  computeTargetDimensions,
  optimizeCoverImage,
} from '../cache/optimizeCoverImage';

describe('computeTargetDimensions', () => {
  it('downscales oversized portrait images while preserving aspect ratio', () => {
    expect(computeTargetDimensions(1024, 1536, 512, 768)).toEqual({
      width: 512,
      height: 768,
      resized: true,
    });
  });

  it('downscales oversized landscape images to fit within max bounds', () => {
    expect(computeTargetDimensions(1024, 512, 512, 768)).toEqual({
      width: 512,
      height: 256,
      resized: true,
    });
  });

  it('never upscales images already within target dimensions', () => {
    expect(computeTargetDimensions(180, 248, 512, 768)).toEqual({
      width: 180,
      height: 248,
      resized: false,
    });
  });

  it('defaults to 800x1200 maximum bounds', () => {
    expect(computeTargetDimensions(1600, 2400)).toEqual({
      width: 800,
      height: 1200,
      resized: true,
    });
  });
});

describe('optimizeCoverImage', () => {
  const originalCreateImageBitmap = globalThis.createImageBitmap;
  const originalOffscreenCanvas = globalThis.OffscreenCanvas;

  afterEach(() => {
    vi.restoreAllMocks();
    globalThis.createImageBitmap = originalCreateImageBitmap;
    globalThis.OffscreenCanvas = originalOffscreenCanvas;
  });

  it('returns null for empty blobs and 1x1 placeholder images', async () => {
    const emptyResult = await optimizeCoverImage(new Blob([], { type: 'image/png' }));
    expect(emptyResult).toBeNull();

    const closeMock = vi.fn();
    globalThis.createImageBitmap = vi.fn(async () => ({
      width: 1,
      height: 1,
      close: closeMock,
    })) as unknown as typeof createImageBitmap;

    const tinyResult = await optimizeCoverImage(
      new Blob([new Uint8Array(10)], { type: 'image/gif' }),
    );
    expect(tinyResult).toBeNull();
    expect(closeMock).toHaveBeenCalledOnce();
  });

  it('encodes oversized images to WebP and closes ImageBitmap', async () => {
    const closeMock = vi.fn();
    globalThis.createImageBitmap = vi.fn(async () => ({
      width: 1024,
      height: 1536,
      close: closeMock,
    })) as unknown as typeof createImageBitmap;

    const drawImageMock = vi.fn();
    const convertToBlobMock = vi.fn(async () =>
      new Blob([new Uint8Array(250)], { type: 'image/webp' }),
    );
    class MockOffscreenCanvas {
      width: number;
      height: number;
      constructor(width: number, height: number) {
        this.width = width;
        this.height = height;
      }
      getContext() {
        return {
          imageSmoothingEnabled: false,
          imageSmoothingQuality: 'low',
          drawImage: drawImageMock,
        };
      }
      convertToBlob = convertToBlobMock;
    }
    globalThis.OffscreenCanvas =
      MockOffscreenCanvas as unknown as typeof OffscreenCanvas;

    const rawBlob = new Blob([new Uint8Array(5000)], { type: 'image/jpeg' });
    const result = await optimizeCoverImage(rawBlob);

    expect(result).not.toBeNull();
    expect(result?.type).toBe('image/webp');
    expect(result?.size).toBe(250);
    expect(drawImageMock).toHaveBeenCalledWith(expect.anything(), 0, 0, 800, 1200);
    expect(convertToBlobMock).toHaveBeenCalledWith({
      type: 'image/webp',
      quality: 0.9,
    });
    expect(closeMock).toHaveBeenCalledOnce();
  });

  it('falls back to JPEG when browser silently returns PNG for WebP (Safari behavior)', async () => {
    globalThis.createImageBitmap = vi.fn(async () => ({
      width: 1024,
      height: 1536,
      close: vi.fn(),
    })) as unknown as typeof createImageBitmap;

    const convertToBlobMock = vi.fn(
      async (opts?: { type?: string }): Promise<Blob> => {
        if (opts?.type === 'image/webp') {
          return new Blob([new Uint8Array(9000)], { type: 'image/png' });
        }
        return new Blob([new Uint8Array(320)], { type: 'image/jpeg' });
      },
    );
    class MockOffscreenCanvas {
      constructor(
        public width: number,
        public height: number,
      ) {}
      getContext() {
        return {
          imageSmoothingEnabled: false,
          imageSmoothingQuality: 'low',
          drawImage: vi.fn(),
        };
      }
      convertToBlob = convertToBlobMock;
    }
    globalThis.OffscreenCanvas =
      MockOffscreenCanvas as unknown as typeof OffscreenCanvas;

    const rawBlob = new Blob([new Uint8Array(4000)], { type: 'image/jpeg' });
    const result = await optimizeCoverImage(rawBlob);

    expect(result?.type).toBe('image/jpeg');
    expect(result?.size).toBe(320);
    expect(convertToBlobMock).toHaveBeenCalledTimes(2);
  });

  it('keeps the original blob when not resized and re-encoding is larger', async () => {
    globalThis.createImageBitmap = vi.fn(async () => ({
      width: 180,
      height: 248,
      close: vi.fn(),
    })) as unknown as typeof createImageBitmap;

    class MockOffscreenCanvas {
      constructor(
        public width: number,
        public height: number,
      ) {}
      getContext() {
        return {
          imageSmoothingEnabled: false,
          imageSmoothingQuality: 'low',
          drawImage: vi.fn(),
        };
      }
      async convertToBlob() {
        return new Blob([new Uint8Array(1200)], { type: 'image/webp' });
      }
    }
    globalThis.OffscreenCanvas =
      MockOffscreenCanvas as unknown as typeof OffscreenCanvas;

    const rawBlob = new Blob([new Uint8Array(800)], { type: 'image/jpeg' });
    const result = await optimizeCoverImage(rawBlob);

    expect(result).toBe(rawBlob);
  });
});
