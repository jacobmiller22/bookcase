import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { AppProvider } from '../../../composition/AppContext';
import type { AppContainer } from '../../../composition/createAppContainer';
import type { CoverCachePort } from '../../../ports/CoverCachePort';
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

  it('supports full 360-degree free pointer drag, tap cycling, and bidirectional keyboard stepping', () => {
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

    fireEvent.pointerDown(root, { pointerId: 1, clientX: 100 });
    fireEvent.pointerUp(root, { pointerId: 1, clientX: 100 });
    expect(root.getAttribute('data-pose')).toBe('back');

    fireEvent.pointerDown(root, { pointerId: 1, clientX: 100 });
    fireEvent.pointerUp(root, { pointerId: 1, clientX: 100 });
    expect(root.getAttribute('data-pose')).toBe('pages');

    fireEvent.pointerDown(root, { pointerId: 1, clientX: 100 });
    fireEvent.pointerUp(root, { pointerId: 1, clientX: 100 });
    expect(root.getAttribute('data-pose')).toBe('angled');

    // Keyboard ArrowLeft steps backward angled -> pages; ArrowRight steps forward pages -> angled
    fireEvent.keyDown(root, { key: 'ArrowLeft' });
    expect(root.getAttribute('data-pose')).toBe('pages');
    fireEvent.keyDown(root, { key: 'ArrowRight' });
    expect(root.getAttribute('data-pose')).toBe('angled');

    // Unclamped 360-degree pointer drag: dragging +260px from 26deg -> 26 + 234 = 260deg (pages), stays at 260deg
    fireEvent.pointerDown(root, { pointerId: 2, clientX: 100 });
    fireEvent.pointerMove(root, { pointerId: 2, clientX: 360 });
    expect(root.getAttribute('data-rotation-y')).toBe('260');
    fireEvent.pointerUp(root, { pointerId: 2, clientX: 360 });
    expect(root.getAttribute('data-rotation-y')).toBe('260');
    expect(root.getAttribute('data-pose')).toBe('pages');
    expect(onPoseChange).toHaveBeenLastCalledWith('pages');
  });
});
