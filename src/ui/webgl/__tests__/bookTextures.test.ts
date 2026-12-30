import * as THREE from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { BookTextureCache } from '../bookTextures';
import {
  getClampedDevicePixelRatio,
  isWebGL2Supported,
  prefersReducedMotion,
} from '../webglSupport';
import {
  clearCoverAspectRatioCache,
  deriveFallbackBookPalette,
  getCachedCoverAspectRatio,
} from '../../components/book3dAppearance';

describe('webglSupport', () => {
  it('safely reports WebGL2 support as false in jsdom and clamps DPR', () => {
    expect(isWebGL2Supported()).toBe(false);
    expect(getClampedDevicePixelRatio()).toBeGreaterThanOrEqual(1);
    expect(getClampedDevicePixelRatio()).toBeLessThanOrEqual(3);
    expect(typeof prefersReducedMotion()).toBe('boolean');
  });
});

describe('BookTextureCache', () => {
  const originalImage = globalThis.Image;

  afterEach(() => {
    globalThis.Image = originalImage;
    clearCoverAspectRatioCache();
    vi.restoreAllMocks();
  });

  it('synthesizes fallback cover, spine, metalness, and back cover textures', () => {
    const cache = new BookTextureCache(8);
    const bundle = cache.acquire(
      {
        title: 'Dune',
        authors: ['Frank Herbert'],
        publishedYear: 1965,
        pageCount: 412,
        resolvedCoverUrl: null,
        palette: deriveFallbackBookPalette('Dune'),
        width: 120,
        height: 180,
        depth: 36,
        tone: 'dark',
      },
      16,
      () => {},
    );

    expect(bundle.coverLoaded).toBe(false);
    expect(bundle.coverMap.colorSpace).toBe(THREE.SRGBColorSpace);
    expect(bundle.coverMap.anisotropy).toBe(16);
    expect((bundle.coverMap.image as HTMLCanvasElement).width).toBe(640);
    expect((bundle.coverMap.image as HTMLCanvasElement).height).toBe(960);
    expect((bundle.backCoverMap.image as HTMLCanvasElement).width).toBe(640);
    expect((bundle.backCoverMap.image as HTMLCanvasElement).height).toBe(960);
    expect(bundle.spineColorMap.image.width).toBe(216);
    expect(bundle.spineColorMap.image.height).toBe(1080);
    expect(bundle.spineMetalnessMap.colorSpace).toBe(THREE.NoColorSpace);
    expect(bundle.backCoverMap.colorSpace).toBe(THREE.SRGBColorSpace);

    cache.dispose();
  });

  it('loads resolvedCoverUrl asynchronously, replaces fallback cover, and notifies callback', () => {
    interface MockImg {
      crossOrigin: string;
      src: string;
      onload: (() => void) | null;
      onerror: (() => void) | null;
      width: number;
      height: number;
    }

    const instances: MockImg[] = [];

    class MockImage implements MockImg {
      crossOrigin = '';
      src = '';
      onload: (() => void) | null = null;
      onerror: (() => void) | null = null;
      width = 512;
      height = 768;
      constructor() {
        instances.push(this);
      }
    }

    globalThis.Image = MockImage as unknown as typeof Image;

    const cache = new BookTextureCache(8);
    const events: string[] = [];
    const onCoverReady = vi.fn((updatedBundle) => {
      events.push('callback');
      expect(updatedBundle.coverLoaded).toBe(true);
      expect(updatedBundle.coverMap).not.toBe(initialBundle.coverMap);
    });

    const input = {
      title: 'Piranesi',
      authors: ['Susanna Clarke'],
      publishedYear: 2020,
      pageCount: 272,
      resolvedCoverUrl: 'blob:http://localhost/piranesi',
      palette: deriveFallbackBookPalette('Piranesi'),
      width: 120,
      height: 180,
      depth: 26,
      tone: 'dark' as const,
    };

    const initialBundle = cache.acquire(input, 12, onCoverReady);
    expect(initialBundle.coverLoaded).toBe(false);
    const img = instances[0];
    expect(img?.crossOrigin).toBe('anonymous');
    expect(img?.src).toBe('blob:http://localhost/piranesi');

    const originalDispose = initialBundle.coverMap.dispose.bind(initialBundle.coverMap);
    const fallbackDisposeSpy = vi
      .spyOn(initialBundle.coverMap, 'dispose')
      .mockImplementation(() => {
        events.push('dispose');
        originalDispose();
      });
    img?.onload?.();

    expect(onCoverReady).toHaveBeenCalledOnce();
    expect(fallbackDisposeSpy).toHaveBeenCalledOnce();
    expect(events).toEqual(['callback', 'dispose']);

    const updatedBundle = cache.acquire(input, 12, onCoverReady);
    expect(updatedBundle.coverLoaded).toBe(true);
    expect(updatedBundle.coverMap.colorSpace).toBe(THREE.SRGBColorSpace);
    expect(updatedBundle.coverMap.minFilter).toBe(THREE.LinearMipmapLinearFilter);
    expect(updatedBundle.coverMap.magFilter).toBe(THREE.LinearFilter);
    expect(updatedBundle.coverMap.anisotropy).toBe(12);
    expect((updatedBundle.coverMap.image as HTMLCanvasElement).width).toBeGreaterThanOrEqual(768);

    cache.dispose();
  });

  it('evicts least-recently-used entries and disposes their textures', () => {
    const cache = new BookTextureCache(2);

    const makeInput = (title: string) => ({
      title,
      authors: ['Author'],
      resolvedCoverUrl: null,
      palette: deriveFallbackBookPalette(title),
      width: 120,
      height: 180,
      depth: 24,
      tone: 'dark' as const,
    });

    const first = cache.acquire(makeInput('Book One'), 4, () => {});
    const second = cache.acquire(makeInput('Book Two'), 4, () => {});

    const firstCoverDispose = vi.spyOn(first.coverMap, 'dispose');
    const firstSpineDispose = vi.spyOn(first.spineColorMap, 'dispose');
    const secondCoverDispose = vi.spyOn(second.coverMap, 'dispose');

    // Touch Book One so Book Two becomes LRU
    cache.acquire(makeInput('Book One'), 4, () => {});

    // Adding Book Three should evict Book Two
    cache.acquire(makeInput('Book Three'), 4, () => {});

    expect(firstCoverDispose).not.toHaveBeenCalled();
    expect(firstSpineDispose).not.toHaveBeenCalled();
    expect(secondCoverDispose).toHaveBeenCalledOnce();

    cache.dispose();
  });

  it('renders full-resolution crisp textures for pixel-rpg with LinearMipmapLinearFilter and separates cache entries by themeId', () => {
    const cache = new BookTextureCache(8);
    const baseInput = {
      title: 'Chrono Tome',
      authors: ['Pixel Sage'],
      publishedYear: 1995,
      pageCount: 320,
      resolvedCoverUrl: null,
      palette: deriveFallbackBookPalette('Chrono Tome'),
      width: 120,
      height: 180,
      depth: 30,
      tone: 'dark' as const,
    };

    const academiaBundle = cache.acquire(
      { ...baseInput, themeId: 'dark-academia' },
      8,
      () => {},
    );
    const pixelBundle = cache.acquire(
      { ...baseInput, themeId: 'pixel-rpg' },
      8,
      () => {},
    );

    expect(pixelBundle).not.toBe(academiaBundle);
    expect((pixelBundle.coverMap.image as HTMLCanvasElement).width).toBe(640);
    expect((pixelBundle.coverMap.image as HTMLCanvasElement).height).toBe(960);
    expect(pixelBundle.spineColorMap.image.width).toBe(192);
    expect(pixelBundle.spineColorMap.image.height).toBe(1080);
    expect(pixelBundle.coverMap.minFilter).toBe(THREE.LinearMipmapLinearFilter);
    expect(pixelBundle.coverMap.magFilter).toBe(THREE.LinearFilter);
    expect(pixelBundle.coverMap.generateMipmaps).toBe(true);
    expect(pixelBundle.coverMap.anisotropy).toBe(8);

    cache.dispose();
  });

  it('preserves square aspect ratio at high resolution for fallback and back-cover text canvases', () => {
    const cache = new BookTextureCache(4);
    const squareBundle = cache.acquire(
      {
        title: 'Square Monograph',
        authors: ['Artist'],
        publishedYear: 2024,
        pageCount: 240,
        resolvedCoverUrl: null,
        palette: deriveFallbackBookPalette('Square Monograph'),
        width: 120,
        height: 120,
        depth: 24,
        tone: 'dark',
      },
      16,
      () => {},
    );

    expect((squareBundle.coverMap.image as HTMLCanvasElement).width).toBe(640);
    expect((squareBundle.coverMap.image as HTMLCanvasElement).height).toBe(640);
    expect((squareBundle.backCoverMap.image as HTMLCanvasElement).width).toBe(640);
    expect((squareBundle.backCoverMap.image as HTMLCanvasElement).height).toBe(640);

    cache.dispose();
  });

  it('draws full uncropped cover within 2% aspect tolerance and records natural dimensions', () => {
    const drawImageCalls: number[][] = [];
    const origGetContext = HTMLCanvasElement.prototype.getContext;
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(
      function (this: HTMLCanvasElement, contextId: string) {
        if (contextId === '2d') {
          return {
            fillStyle: '',
            strokeStyle: '',
            globalAlpha: 1,
            lineWidth: 1,
            font: '',
            textAlign: 'left',
            textBaseline: 'top',
            imageSmoothingEnabled: true,
            imageSmoothingQuality: 'high',
            fillRect: vi.fn(),
            strokeRect: vi.fn(),
            fillText: vi.fn(),
            measureText: vi.fn(() => ({ width: 20 })),
            createLinearGradient: vi.fn(() => ({ addColorStop: vi.fn() })),
            save: vi.fn(),
            restore: vi.fn(),
            translate: vi.fn(),
            rotate: vi.fn(),
            drawImage: vi.fn((_img: unknown, ...args: number[]) => {
              drawImageCalls.push(args);
            }),
          } as unknown as CanvasRenderingContext2D;
        }
        return origGetContext.call(this, contextId as '2d');
      },
    );

    const instances: Array<{
      crossOrigin: string;
      src: string;
      onload: (() => void) | null;
      onerror: (() => void) | null;
      naturalWidth: number;
      naturalHeight: number;
      width: number;
      height: number;
    }> = [];

    class MockImage {
      crossOrigin = '';
      src = '';
      onload: (() => void) | null = null;
      onerror: (() => void) | null = null;
      naturalWidth = 400;
      naturalHeight = 405; // ~1.2% off 1:1 square
      width = 400;
      height = 405;
      constructor() {
        instances.push(this);
      }
    }

    globalThis.Image = MockImage as unknown as typeof Image;

    const cache = new BookTextureCache(8);
    cache.acquire(
      {
        title: 'Square Art',
        authors: ['Artist'],
        resolvedCoverUrl: 'blob:http://localhost/square-art',
        palette: deriveFallbackBookPalette('Square Art'),
        width: 120,
        height: 120,
        depth: 24,
        tone: 'dark',
      },
      8,
      () => {},
    );

    instances[0]?.onload?.();

    expect(drawImageCalls).toHaveLength(1);
    // Full source image drawn without trimming: sx=0, sy=0, cropW=400, cropH=405
    expect(drawImageCalls[0]?.slice(0, 4)).toEqual([0, 0, 400, 405]);
    expect(
      getCachedCoverAspectRatio('blob:http://localhost/square-art'),
    ).toBeCloseTo(400 / 405, 5);

    // Now test a mismatched aspect (>2%) triggers center-crop
    drawImageCalls.length = 0;
    cache.acquire(
      {
        title: 'Mismatched',
        authors: ['Artist'],
        resolvedCoverUrl: 'blob:http://localhost/wide-art',
        palette: deriveFallbackBookPalette('Mismatched'),
        width: 100,
        height: 150,
        depth: 24,
        tone: 'dark',
      },
      8,
      () => {},
    );
    instances[1]!.naturalWidth = 500;
    instances[1]!.naturalHeight = 500;
    instances[1]!.width = 500;
    instances[1]!.height = 500;
    instances[1]?.onload?.();

    expect(drawImageCalls).toHaveLength(1);
    expect(drawImageCalls[0]?.[0]).toBeGreaterThan(0);
    expect(drawImageCalls[0]?.[2]).toBeLessThan(500);

    cache.dispose();
  });
});
