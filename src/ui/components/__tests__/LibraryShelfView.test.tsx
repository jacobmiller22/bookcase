import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from '@testing-library/react';
import { ThemeService } from '../../../application/ThemeService';
import { AppProvider } from '../../../composition/AppContext';
import type { AppContainer } from '../../../composition/createAppContainer';
import type { Library, LibraryBook } from '../../../domain/models';
import type { CoverCachePort } from '../../../ports/CoverCachePort';
import * as webglSupport from '../../webgl/webglSupport';
import { LibraryShelfView } from '../LibraryShelfView';

function createFakeCoverCache(): CoverCachePort {
  return {
    getCachedUrl: () => null,
    resolveCoverUrl: vi.fn(async () => null),
    prefetchCovers: vi.fn(async () => undefined),
    clear: vi.fn(async () => undefined),
  };
}

function createTestContainer(): AppContainer {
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
        version: '0.22.0',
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
    coverCache: createFakeCoverCache(),
    isPreview: false,
  };
}

function makeBook(
  id: string,
  title: string,
  overrides: Partial<LibraryBook> = {},
): LibraryBook {
  return {
    id,
    isbn13: null,
    isbn10: null,
    title,
    authors: overrides.authors ?? ['Author Name'],
    coverUrl: overrides.coverUrl ?? null,
    publishedYear: overrides.publishedYear ?? 2024,
    pageCount: overrides.pageCount ?? 320,
    placement: overrides.placement ?? null,
    reading: overrides.reading ?? {
      status: 'unread',
      progress: null,
      startedAt: null,
      finishedAt: null,
      updatedAt: null,
    },
    addedAt: overrides.addedAt ?? '2026-01-01T00:00:00.000Z',
  };
}

function makeSampleLibrary(): Library {
  const b1 = makeBook('b1', 'Designing Data-Intensive Applications', {
    authors: ['Martin Kleppmann'],
    placement: { caseId: 'c1', shelfId: 's1', position: 1 },
    reading: {
      status: 'reading',
      progress: { unit: 'percentage', value: 45 },
      startedAt: '2026-01-02T00:00:00.000Z',
      finishedAt: null,
      updatedAt: '2026-01-03T00:00:00.000Z',
    },
  });
  const b2 = makeBook('b2', 'The Pragmatic Programmer', {
    authors: ['David Thomas', 'Andrew Hunt'],
    placement: { caseId: 'c1', shelfId: 's1', position: 2 },
  });
  const b3 = makeBook('b3', 'Clean Code', {
    authors: ['Robert C. Martin'],
    placement: { caseId: 'c1', shelfId: 's2', position: 1 },
  });
  const b4 = makeBook('b4', 'Dune', {
    authors: ['Frank Herbert'],
    placement: null,
  });

  return {
    id: 'lib-1',
    ownerId: 'local-user',
    name: 'My Library',
    cases: [
      {
        id: 'c1',
        name: 'Studio',
        order: 1,
        shelves: [
          { id: 's1', caseId: 'c1', name: 'Top Shelf', order: 1 },
          { id: 's2', caseId: 'c1', name: 'Bottom Shelf', order: 2 },
        ],
      },
    ],
    books: [b1, b2, b3, b4],
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-03T00:00:00.000Z',
  };
}

describe('LibraryShelfView', () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('renders empty state with far-right Add Bookcase button and creates a bookcase in a bottom sheet', () => {
    const onCreateCase = vi.fn(() => 'c-new');
    const emptyLib: Library = {
      id: 'lib-empty',
      ownerId: 'local-user',
      name: 'My Library',
      cases: [],
      books: [],
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
    };

    render(
      <AppProvider container={createTestContainer()}>
        <LibraryShelfView
          library={emptyLib}
          defaultCaseName="Unorganized"
          onCreateCase={onCreateCase}
          onOpenBookDetail={vi.fn()}
          onOpenCase={vi.fn()}
          onOpenUnorganized={vi.fn()}
        />
      </AppProvider>,
    );

    const shelfView = screen.getByTestId('library-shelf-view');
    expect(screen.getByTestId('shelf-empty-state')).toBeTruthy();
    expect(screen.getByTestId('shelf-case-switcher')).toBeTruthy();
    expect(screen.queryByTestId('new-case-sheet')).toBeNull();

    const addBtn = screen.getByTestId('new-case-button');
    expect(addBtn.textContent).toContain('Add Bookcase');

    fireEvent.click(addBtn);

    const sheet = screen.getByTestId('new-case-sheet');
    expect(sheet.getAttribute('role')).toBe('dialog');
    expect(sheet.getAttribute('aria-modal')).toBe('true');
    const form = screen.getByTestId('new-case-form');
    expect(sheet.contains(form)).toBe(true);
    expect(shelfView.contains(form)).toBe(false);

    fireEvent.change(screen.getByTestId('new-case-input'), {
      target: { value: 'Study' },
    });
    fireEvent.change(screen.getByTestId('new-case-shelf-input'), {
      target: { value: 'Top' },
    });
    fireEvent.click(screen.getByTestId('new-case-submit'));
    expect(onCreateCase).toHaveBeenCalledWith('Study', 'Top');
    expect(screen.queryByTestId('new-case-sheet')).toBeNull();

    // Empty-state Add Bookcase button also opens the bottom sheet
    fireEvent.click(screen.getByTestId('shelf-empty-add-case'));
    expect(screen.getByTestId('new-case-sheet')).toBeTruthy();
  });

  it('renders stacked rows, streamlined bottom plinth without nav/open buttons, slides via drag, and switches bookcases', () => {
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
      for (let i = 0; i < maxFrames && rafQueue.length > 0; i += 1) {
        const cb = rafQueue.shift();
        if (!cb) break;
        nowMs += 16;
        act(() => {
          cb(nowMs);
        });
      }
    };

    const onOpenBookDetail = vi.fn();
    const library = makeSampleLibrary();

    render(
      <AppProvider container={createTestContainer()}>
        <LibraryShelfView
          library={library}
          defaultCaseName="Unorganized"
          onCreateCase={vi.fn(() => null)}
          onOpenBookDetail={onOpenBookDetail}
          onOpenCase={vi.fn()}
          onOpenUnorganized={vi.fn()}
        />
      </AppProvider>,
    );

    expect(screen.getByTestId('shelf-cabinet-title').textContent).toBe('Studio');
    expect(screen.getByTestId('shelf-row-stage-shelf-c1-s1')).toBeTruthy();
    expect(screen.getByTestId('shelf-row-stage-shelf-c1-s2')).toBeTruthy();

    // Streamlined bottom plinth: no Open Book / Prev / Next buttons, single status tag
    expect(screen.queryByTestId('shelf-open-book-button')).toBeNull();
    expect(screen.queryByTestId('shelf-prev-button')).toBeNull();
    expect(screen.queryByTestId('shelf-next-button')).toBeNull();
    expect(screen.getByTestId('shelf-selected-status').textContent).toBe(
      'Reading · 45%',
    );

    const b1Slot = screen.getByTestId('shelf-book-b1');
    const b2Slot = screen.getByTestId('shelf-book-b2');

    expect(b1Slot.getAttribute('data-selected')).toBe('true');
    expect(b1Slot.getAttribute('data-book-rotate-y')).toBe('6');
    expect(b2Slot.getAttribute('data-selected')).toBe('false');
    expect(b2Slot.getAttribute('data-book-rotate-y')).toBe('90');
    expect(screen.getByTestId('shelf-row-counter-shelf-c1-s1').textContent).toBe(
      '1 / 2',
    );
    expect(screen.getByTestId('shelf-selected-card').textContent).toContain(
      'Designing Data-Intensive Applications',
    );
    expect(screen.getByTestId('book-3d-bookmark-ribbon')).toBeTruthy();

    // Horizontal drag left on Top Shelf -> slides to b2
    const topStage = screen.getByTestId('shelf-row-stage-shelf-c1-s1');
    fireEvent.pointerDown(topStage, { pointerId: 1, clientX: 220, clientY: 120 });
    nowMs += 16;
    fireEvent.pointerMove(topStage, { pointerId: 1, clientX: 150, clientY: 120 });
    nowMs += 150;
    fireEvent.pointerUp(topStage, { pointerId: 1, clientX: 150, clientY: 120 });
    flushAnimationFrames();

    expect(b2Slot.getAttribute('data-selected')).toBe('true');
    expect(b2Slot.getAttribute('data-book-rotate-y')).toBe('6');
    expect(b1Slot.getAttribute('data-book-rotate-y')).toBe('90');
    expect(screen.getByTestId('shelf-row-counter-shelf-c1-s1').textContent).toBe(
      '2 / 2',
    );

    // Switch bookcase pill to Unorganized -> shows Dune
    fireEvent.click(screen.getByTestId('shelf-case-pill-unorganized'));
    expect(screen.getByTestId('shelf-cabinet-title').textContent).toBe(
      'Unorganized',
    );
    expect(screen.getByTestId('shelf-book-b4').getAttribute('data-selected')).toBe(
      'true',
    );

    // Tapping the streamlined bottom plinth opens book detail for Dune
    fireEvent.click(screen.getByTestId('shelf-selected-card'));
    expect(onOpenBookDetail).toHaveBeenCalledWith('b4');
  });

  it('mounts shared WebGL2 canvas without CSS Book3D when WebGL2 is supported', () => {
    vi.spyOn(webglSupport, 'isWebGL2Supported').mockReturnValue(true);

    const library = makeSampleLibrary();
    render(
      <AppProvider container={createTestContainer()}>
        <LibraryShelfView
          library={library}
          defaultCaseName="Unorganized"
          onCreateCase={vi.fn(() => null)}
          onOpenBookDetail={vi.fn()}
          onOpenCase={vi.fn()}
          onOpenUnorganized={vi.fn()}
        />
      </AppProvider>,
    );

    const canvas = screen.getByTestId('shelf-webgl-canvas');
    expect(canvas).toBeTruthy();
    expect(canvas.getAttribute('data-renderer')).toBe('webgl2');

    // WebGL mode renders lightweight hit-target slots instead of CSS Book3D
    expect(screen.getByTestId('shelf-book-b1')).toBeTruthy();
    expect(screen.queryByTestId('shelf-book-3d-b1')).toBeNull();
    expect(screen.getByTestId('book-3d-bookmark-ribbon')).toBeTruthy();
  });
});
