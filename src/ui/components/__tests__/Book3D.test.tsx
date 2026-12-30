import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { ThemeService } from '../../../application/ThemeService';
import { AppProvider } from '../../../composition/AppContext';
import type { AppContainer } from '../../../composition/createAppContainer';
import type { CoverCachePort } from '../../../ports/CoverCachePort';
import * as webglSupport from '../../webgl/webglSupport';
import { clearCoverAspectRatioCache } from '../book3dAppearance';
import {
  Book3D,
  classifyPoseFromAngle,
  nearestEquivalentAngle,
  normalizeAngle360,
} from '../Book3D';

function createFakeCoverCache(initial?: Record<string, string>): CoverCachePort {
  const urls = new Map<string, string>(Object.entries(initial ?? {}));
  return {
    getCachedUrl: (remoteUrl) => urls.get(remoteUrl) ?? null,
    resolveCoverUrl: vi.fn(async (remoteUrl) => urls.get(remoteUrl) ?? null),
    prefetchCovers: vi.fn(async () => undefined),
    clear: vi.fn(async () => {
      urls.clear();
    }),
  };
}

function createTestContainer(coverCache: CoverCachePort): AppContainer {
  return {
    libraryService: {} as AppContainer['libraryService'],
    themeService: new ThemeService({
      preferencePort: { loadSelectedTheme: () => null, saveSelectedTheme: () => {} },
      entitlementPort: {
        getUnlockedThemeIds: () => new Set(['dark-academia', 'pixel-rpg']),
        isThemeUnlocked: () => true,
      },
    }),
    barcodeScanner: {
      isSupported: () => false,
      start: vi.fn(),
    },
    haptics: {
      unlock: vi.fn(),
      triggerScanSuccess: vi.fn(),
      triggerScanWarning: vi.fn(),
    },
    appMetadata: {
      getMetadata: () => ({
        version: '0.1.0',
        buildId: 'test',
        releasedAt: '2026-01-01T00:00:00.000Z',
        installedAt: '2026-01-01T00:00:00.000Z',
        updatedAt: null,
        previousVersion: null,
      }),
    },
    appUpdater: {
      checkForUpdate: vi.fn(async () => ({ status: 'up_to_date' as const })),
    },
    coverCache,
    isPreview: false,
  };
}

describe('Book3D angle helpers', () => {
  it('normalizes positive and negative angles into [0, 360)', () => {
    expect(normalizeAngle360(0)).toBe(0);
    expect(normalizeAngle360(360)).toBe(0);
    expect(normalizeAngle360(-90)).toBe(270);
    expect(normalizeAngle360(450)).toBe(90);
  });

  it('computes shortest-path equivalent angles across wrap-around', () => {
    expect(nearestEquivalentAngle(250, 26)).toBe(386);
    expect(nearestEquivalentAngle(26, 272)).toBe(-88);
    expect(nearestEquivalentAngle(180, 272)).toBe(272);
  });

  it('classifies angles across all four quadrants', () => {
    expect(classifyPoseFromAngle(20)).toBe('angled');
    expect(classifyPoseFromAngle(90)).toBe('spine');
    expect(classifyPoseFromAngle(180)).toBe('back');
    expect(classifyPoseFromAngle(270)).toBe('pages');
    expect(classifyPoseFromAngle(350)).toBe('angled');
  });
});

describe('Book3D', () => {
  afterEach(() => {
    cleanup();
    clearCoverAspectRatioCache();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('renders cached cover image, spine typography, back cover metadata, and page edge', () => {
    const remoteUrl = 'https://covers.openlibrary.org/b/id/123-L.jpg';
    const coverCache = createFakeCoverCache({ [remoteUrl]: 'blob:book3d-123' });

    render(
      <AppProvider container={createTestContainer(coverCache)}>
        <Book3D
          coverUrl={remoteUrl}
          title="Designing Data-Intensive Applications"
          authors={['Martin Kleppmann']}
          pageCount={616}
          publishedYear={2017}
          width={144}
        />
      </AppProvider>,
    );

    const root = screen.getByTestId('book-3d');
    const img = screen.getByTestId('book-cover-img') as HTMLImageElement;
    const spine = screen.getByTestId('book-3d-spine');
    const back = screen.getByTestId('book-3d-back');
    const pages = screen.getByTestId('book-3d-pages');

    expect(img.getAttribute('src')).toBe('blob:book3d-123');
    expect(root.getAttribute('data-cover-src')).toBe('blob:book3d-123');
    expect(root.getAttribute('data-renderer')).toBe('css');
    expect(img.getAttribute('draggable')).toBe('false');
    expect(spine.textContent).toContain('Designing Data-Intensive Applications');
    expect(spine.textContent).toContain('Martin Kleppmann');
    expect(spine.textContent).toContain('2017');
    expect(back.textContent).toContain('Designing Data-Intensive Applications');
    expect(back.textContent).toContain('Martin Kleppmann');
    expect(back.textContent).toContain('2017 · 616 pages');
    expect(pages).toBeTruthy();
    expect(Number(root.getAttribute('data-spine-depth'))).toBeGreaterThanOrEqual(34);
  });

  it('renders fallback cover and fallback palette when coverUrl is null', () => {
    const coverCache = createFakeCoverCache();

    render(
      <AppProvider container={createTestContainer(coverCache)}>
        <Book3D
          coverUrl={null}
          title="The Pragmatic Programmer"
          authors={['Andrew Hunt']}
        />
      </AppProvider>,
    );

    const root = screen.getByTestId('book-3d');
    expect(root.getAttribute('data-palette-source')).toBe('fallback');
    expect(screen.getByTestId('book-cover-fallback')).toBeTruthy();
  });

  it('respects all controlled pose angles across 360 degrees', () => {
    const coverCache = createFakeCoverCache();
    const container = createTestContainer(coverCache);

    const { rerender } = render(
      <AppProvider container={container}>
        <Book3D coverUrl={null} title="Dune" authors={['Frank Herbert']} pose="angled" />
      </AppProvider>,
    );
    expect(screen.getByTestId('book-3d').getAttribute('data-rotation-y')).toBe('26');

    rerender(
      <AppProvider container={container}>
        <Book3D coverUrl={null} title="Dune" authors={['Frank Herbert']} pose="spine" />
      </AppProvider>,
    );
    expect(screen.getByTestId('book-3d').getAttribute('data-rotation-y')).toBe('88');

    rerender(
      <AppProvider container={container}>
        <Book3D coverUrl={null} title="Dune" authors={['Frank Herbert']} pose="back" />
      </AppProvider>,
    );
    expect(screen.getByTestId('book-3d').getAttribute('data-rotation-y')).toBe('180');

    rerender(
      <AppProvider container={container}>
        <Book3D coverUrl={null} title="Dune" authors={['Frank Herbert']} pose="pages" />
      </AppProvider>,
    );
    expect(screen.getByTestId('book-3d').getAttribute('data-rotation-y')).toBe('272');

    rerender(
      <AppProvider container={container}>
        <Book3D coverUrl={null} title="Dune" authors={['Frank Herbert']} pose="cover" />
      </AppProvider>,
    );
    expect(screen.getByTestId('book-3d').getAttribute('data-rotation-y')).toBe('0');
  });

  it('supports faster drag sensitivity, inertia flicks, snap-wobble to 3 presets, mid-flight grab, tap cycling, and keyboard stepping', () => {
    if (typeof globalThis.PointerEvent === 'undefined') {
      class TestPointerEvent extends MouseEvent {
        readonly pointerId: number;
        constructor(type: string, init?: PointerEventInit) {
          super(type, init);
          this.pointerId = init?.pointerId ?? 0;
        }
      }
      vi.stubGlobal('PointerEvent', TestPointerEvent);
    }

    let nowMs = 1000;
    vi.spyOn(performance, 'now').mockImplementation(() => nowMs);

    const rafQueue: FrameRequestCallback[] = [];
    vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => {
      rafQueue.push(cb);
      return rafQueue.length;
    });
    vi.stubGlobal('cancelAnimationFrame', vi.fn());

    const flushAnimationFrames = (maxFrames = 240) => {
      for (let i = 0; i < maxFrames && rafQueue.length > 0; i++) {
        const cb = rafQueue.shift();
        if (!cb) break;
        nowMs += 16;
        act(() => {
          cb(nowMs);
        });
      }
    };

    const coverCache = createFakeCoverCache();
    const onPoseChange = vi.fn();

    render(
      <AppProvider container={createTestContainer(coverCache)}>
        <Book3D
          coverUrl={null}
          title="Dune"
          authors={['Frank Herbert']}
          interactive
          onPoseChange={onPoseChange}
        />
      </AppProvider>,
    );

    const root = screen.getByTestId('book-3d');
    const body = root.querySelector('.book-3d-body') as HTMLElement;
    expect(root.getAttribute('data-horizontal-scroll')).toBe('true');
    expect(root.getAttribute('draggable')).toBe('false');
    expect(root.getAttribute('data-pose')).toBe('angled');

    // Native dragstart is prevented so dragging rotates the book instead of dragging the image
    const dragEvent = new Event('dragstart', { bubbles: true, cancelable: true });
    root.dispatchEvent(dragEvent);
    expect(dragEvent.defaultPrevented).toBe(true);

    // Tap cycles full 360: angled -> spine -> back -> pages -> angled
    fireEvent.pointerDown(root, { pointerId: 1, clientX: 100 });
    fireEvent.pointerUp(root, { pointerId: 1, clientX: 100 });
    expect(root.getAttribute('data-pose')).toBe('spine');
    flushAnimationFrames();
    expect(root.getAttribute('data-rotation-y')).toBe('88');

    fireEvent.pointerDown(root, { pointerId: 1, clientX: 100 });
    fireEvent.pointerUp(root, { pointerId: 1, clientX: 100 });
    expect(root.getAttribute('data-pose')).toBe('back');
    flushAnimationFrames();
    expect(root.getAttribute('data-rotation-y')).toBe('180');

    fireEvent.pointerDown(root, { pointerId: 1, clientX: 100 });
    fireEvent.pointerUp(root, { pointerId: 1, clientX: 100 });
    expect(root.getAttribute('data-pose')).toBe('pages');
    flushAnimationFrames();
    expect(root.getAttribute('data-rotation-y')).toBe('272');

    fireEvent.pointerDown(root, { pointerId: 1, clientX: 100 });
    fireEvent.pointerUp(root, { pointerId: 1, clientX: 100 });
    expect(root.getAttribute('data-pose')).toBe('angled');
    flushAnimationFrames();
    expect(root.getAttribute('data-rotation-y')).toBe('26');

    // Keyboard ArrowLeft steps backward angled -> pages; ArrowRight steps forward pages -> angled
    fireEvent.keyDown(root, { key: 'ArrowLeft' });
    expect(root.getAttribute('data-pose')).toBe('pages');
    flushAnimationFrames();
    fireEvent.keyDown(root, { key: 'ArrowRight' });
    expect(root.getAttribute('data-pose')).toBe('angled');
    flushAnimationFrames();

    // Faster drag sensitivity (1.45 deg/px): +100px from 26deg -> 171deg
    fireEvent.pointerDown(root, { pointerId: 2, clientX: 100 });
    nowMs += 16;
    fireEvent.pointerMove(root, { pointerId: 2, clientX: 200 });
    expect(root.getAttribute('data-rotation-y')).toBe('171');
    // Pause > 90ms so release velocity is zero -> snaps to nearest preset (180 / back)
    nowMs += 150;
    fireEvent.pointerUp(root, { pointerId: 2, clientX: 200 });
    expect(body.getAttribute('data-animating')).toBe('true');
    flushAnimationFrames();
    expect(body.getAttribute('data-animating')).toBe('false');
    expect(root.getAttribute('data-pose')).toBe('back');
    expect(root.getAttribute('data-rotation-y')).toBe('180');

    // Timed high-force flick adjusts force to coast and always land on front (angled / 26deg)
    fireEvent.pointerDown(root, { pointerId: 3, clientX: 100 });
    nowMs += 16;
    fireEvent.pointerMove(root, { pointerId: 3, clientX: 160 });
    nowMs += 16;
    fireEvent.pointerMove(root, { pointerId: 3, clientX: 230 });
    nowMs += 16;
    fireEvent.pointerMove(root, { pointerId: 3, clientX: 300 });
    nowMs += 8;
    fireEvent.pointerUp(root, { pointerId: 3, clientX: 300 });
    expect(body.getAttribute('data-animating')).toBe('true');
    expect(root.getAttribute('data-pose')).toBe('angled');

    // Mid-flight grab cancels animation and captures live angle
    for (let i = 0; i < 4; i++) {
      const cb = rafQueue.shift();
      if (cb) {
        nowMs += 16;
        act(() => cb(nowMs));
      }
    }
    const midAngle = root.getAttribute('data-rotation-y');
    fireEvent.pointerDown(root, { pointerId: 4, clientX: 200 });
    expect(body.getAttribute('data-animating')).toBe('false');
    expect(root.getAttribute('data-rotation-y')).toBe(midAngle);

    // Gentle below-threshold release from mid-flight grab settles onto nearest preset (front, spine, or back)
    nowMs += 16;
    fireEvent.pointerMove(root, { pointerId: 4, clientX: 215 });
    nowMs += 16;
    fireEvent.pointerUp(root, { pointerId: 4, clientX: 215 });
    flushAnimationFrames();

    expect(['angled', 'spine', 'back']).toContain(
      root.getAttribute('data-pose'),
    );
    expect(['26', '88', '180']).toContain(
      root.getAttribute('data-rotation-y'),
    );
    expect(onPoseChange).toHaveBeenLastCalledWith(
      root.getAttribute('data-pose'),
    );

    // High-force flick from spine (88deg) also lands on front (angled / 26deg)
    fireEvent.pointerDown(root, { pointerId: 5, clientX: 100 });
    nowMs += 16;
    fireEvent.pointerMove(root, { pointerId: 5, clientX: 160 });
    nowMs += 16;
    fireEvent.pointerMove(root, { pointerId: 5, clientX: 230 });
    nowMs += 16;
    fireEvent.pointerMove(root, { pointerId: 5, clientX: 300 });
    nowMs += 8;
    fireEvent.pointerUp(root, { pointerId: 5, clientX: 300 });
    flushAnimationFrames();
    expect(root.getAttribute('data-pose')).toBe('angled');
    expect(root.getAttribute('data-rotation-y')).toBe('26');
  }, 15_000);

  it('lazy-loads HeroBookRenderer in WebGL2 mode, updates rotation without per-frame re-renders, and disposes on unmount', async () => {
    const mockInstances: Array<{
      setRotation: ReturnType<typeof vi.fn>;
      updateBook: ReturnType<typeof vi.fn>;
      render: ReturnType<typeof vi.fn>;
      dispose: ReturnType<typeof vi.fn>;
    }> = [];

    vi.doMock('../../webgl/HeroBookRenderer', () => ({
      HeroBookRenderer: class MockHeroBookRenderer {
        setRotation = vi.fn();
        updateBook = vi.fn();
        render = vi.fn();
        dispose = vi.fn();
        constructor() {
          mockInstances.push(this);
        }
      },
    }));

    vi.spyOn(webglSupport, 'isWebGL2Supported').mockReturnValue(true);

    if (typeof globalThis.PointerEvent === 'undefined') {
      class TestPointerEvent extends MouseEvent {
        readonly pointerId: number;
        constructor(type: string, init?: PointerEventInit) {
          super(type, init);
          this.pointerId = init?.pointerId ?? 0;
        }
      }
      vi.stubGlobal('PointerEvent', TestPointerEvent);
    }

    let nowMs = 1000;
    vi.spyOn(performance, 'now').mockImplementation(() => nowMs);
    const rafQueue: FrameRequestCallback[] = [];
    vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => {
      rafQueue.push(cb);
      return rafQueue.length;
    });
    vi.stubGlobal('cancelAnimationFrame', vi.fn());

    const remoteUrl = 'https://covers.openlibrary.org/b/id/999-L.jpg';
    const coverCache = createFakeCoverCache({ [remoteUrl]: 'blob:book3d-999' });

    const { unmount } = render(
      <AppProvider container={createTestContainer(coverCache)}>
        <Book3D
          coverUrl={remoteUrl}
          title="The Left Hand of Darkness"
          authors={['Ursula K. Le Guin']}
          interactive
          showBookmarkRibbon
          testId="hero-webgl-book"
        />
      </AppProvider>,
    );

    const root = screen.getByTestId('hero-webgl-book');
    const canvas = screen.getByTestId('hero-webgl-book-canvas');
    expect(canvas.getAttribute('data-renderer')).toBe('webgl2');
    expect(canvas.className).toContain('pointer-events-none');
    expect(canvas.style.inset).toBe('-24px');

    await waitFor(() => {
      expect(root.getAttribute('data-renderer')).toBe('webgl2');
    });

    expect(root.getAttribute('data-cover-src')).toBe('blob:book3d-999');
    expect(screen.getByTestId('book-3d-bookmark-ribbon')).toBeTruthy();
    expect(mockInstances).toHaveLength(1);
    const renderer = mockInstances[0]!;
    expect(renderer.setRotation).toHaveBeenCalled();

    // Drag updates renderer.setRotation and data-rotation-y directly
    const callsBeforeDrag = renderer.setRotation.mock.calls.length;
    fireEvent.pointerDown(root, { pointerId: 1, clientX: 100 });
    nowMs += 16;
    fireEvent.pointerMove(root, { pointerId: 1, clientX: 150 });
    expect(renderer.setRotation.mock.calls.length).toBeGreaterThan(
      callsBeforeDrag,
    );
    expect(root.getAttribute('data-rotation-y')).toBe('99');

    // Release triggers rAF physics updating data-animating & renderer.setRotation
    nowMs += 150;
    fireEvent.pointerUp(root, { pointerId: 1, clientX: 150 });
    expect(root.getAttribute('data-animating')).toBe('true');

    for (let i = 0; i < 240 && rafQueue.length > 0; i++) {
      const cb = rafQueue.shift();
      if (!cb) break;
      nowMs += 16;
      act(() => cb(nowMs));
    }
    expect(root.getAttribute('data-animating')).toBe('false');
    expect(root.getAttribute('data-pose')).toBe('spine');
    expect(root.getAttribute('data-rotation-y')).toBe('88');

    unmount();
    expect(renderer.dispose).toHaveBeenCalledTimes(1);
  });

  it('applies themeId="pixel-rpg" to root data-theme and CSS fallback faces', () => {
    const coverCache = createFakeCoverCache();
    vi.spyOn(webglSupport, 'isWebGL2Supported').mockReturnValue(false);

    render(
      <AppProvider container={createTestContainer(coverCache)}>
        <Book3D
          coverUrl={null}
          title="Pixel Tome"
          authors={['8-Bit Author']}
          themeId="pixel-rpg"
          showBookmarkRibbon
        />
      </AppProvider>,
    );

    const root = screen.getByTestId('book-3d');
    expect(root.getAttribute('data-theme')).toBe('pixel-rpg');
    expect(screen.getByTestId('book-3d-spine').className).toContain('rounded-none');
    expect(screen.getByTestId('book-3d-back').className).toContain('rounded-none');
    expect(screen.getByTestId('book-3d-bookmark-ribbon').className).toContain(
      'from-amber-300',
    );
  });

  it('scales dimensions from loaded cover natural aspect ratio unless explicit height is passed', async () => {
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
      naturalHeight = 400;
      onload: (() => void) | null = null;
      onerror: (() => void) | null = null;
      constructor() {
        instances.push(this);
      }
    }

    vi.stubGlobal('Image', MockImage);

    const remoteUrl = 'https://covers.openlibrary.org/b/id/square-L.jpg';
    const coverCache = createFakeCoverCache({ [remoteUrl]: 'blob:square-cover' });
    const container = createTestContainer(coverCache);

    const { rerender } = render(
      <AppProvider container={container}>
        <Book3D
          coverUrl={remoteUrl}
          title="Square Art Book"
          authors={['Artist']}
          width={100}
        />
      </AppProvider>,
    );

    expect(instances.length).toBeGreaterThanOrEqual(1);
    act(() => {
      for (const inst of instances) {
        inst.onload?.();
      }
    });

    const root = screen.getByTestId('book-3d');
    await waitFor(() => {
      expect(root.style.width).toBe('122px');
      expect(root.style.height).toBe('122px');
    });

    // Explicit width + height props are preserved without cover scaling
    rerender(
      <AppProvider container={container}>
        <Book3D
          coverUrl={remoteUrl}
          title="Square Art Book"
          authors={['Artist']}
          width={104}
          height={150}
        />
      </AppProvider>,
    );
    expect(root.style.width).toBe('104px');
    expect(root.style.height).toBe('150px');
  });
});
