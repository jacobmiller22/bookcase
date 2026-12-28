import * as THREE from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { BookTextureCache } from '../bookTextures';
import {
  getClampedDevicePixelRatio,
  isWebGL2Supported,
  prefersReducedMotion,
} from '../webglSupport';
import { deriveFallbackBookPalette } from '../../components/book3dAppearance';

describe('webglSupport', () => {
  it('safely reports WebGL2 support as false in jsdom and clamps DPR', () => {
    expect(isWebGL2Supported()).toBe(false);
    expect(getClampedDevicePixelRatio()).toBeGreaterThanOrEqual(1);
    expect(getClampedDevicePixelRatio()).toBeLessThanOrEqual(2.5);
    expect(typeof prefersReducedMotion()).toBe('boolean');
  });
});

describe('BookTextureCache', () => {
  const originalImage = globalThis.Image;

  afterEach(() => {
    globalThis.Image = originalImage;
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
    expect(bundle.coverMap.anisotropy).toBe(8);
    expect(bundle.spineColorMap.image.width).toBe(108);
    expect(bundle.spineColorMap.image.height).toBe(540);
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
    expect(updatedBundle.coverMap.anisotropy).toBe(8);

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
    expect((pixelBundle.coverMap.image as HTMLCanvasElement).width).toBe(256);
    expect((pixelBundle.coverMap.image as HTMLCanvasElement).height).toBe(384);
    expect(pixelBundle.spineColorMap.image.width).toBe(96);
    expect(pixelBundle.spineColorMap.image.height).toBe(540);
    expect(pixelBundle.coverMap.minFilter).toBe(THREE.LinearMipmapLinearFilter);
    expect(pixelBundle.coverMap.magFilter).toBe(THREE.LinearFilter);
    expect(pixelBundle.coverMap.generateMipmaps).toBe(true);
    expect(pixelBundle.coverMap.anisotropy).toBe(8);

    cache.dispose();
  });
});
