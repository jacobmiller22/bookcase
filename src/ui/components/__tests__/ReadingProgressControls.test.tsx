import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { LibraryService } from '../../../application/LibraryService';
import { ThemeService } from '../../../application/ThemeService';
import { AppProvider, useLibrary } from '../../../composition/AppContext';
import type { AppContainer } from '../../../composition/createAppContainer';
import type { Library } from '../../../domain/models';
import { ReadingProgressControls } from '../ReadingProgressControls';

function createRealLibraryService(initialLibrary?: Library): LibraryService {
  let stored: Library | null = initialLibrary ?? null;
  let seq = 10;

  return new LibraryService({
    repository: {
      load: () => stored,
      save: (lib) => {
        stored = lib;
      },
      exportJson: (lib) => JSON.stringify(lib),
      parseImportJson: (raw) => JSON.parse(raw) as Library,
    },
    catalog: {
      lookupByIsbn: vi.fn(async () => ({ status: 'not_found' as const })),
      searchByTitle: vi.fn(async () => ({ status: 'ok' as const, books: [] })),
    },
    clock: {
      nowIso: () => '2026-12-30T14:00:00.000Z',
    },
    idGenerator: {
      nextId: () => `id-${++seq}`,
    },
  });
}

function createTestContainer(
  libraryService: LibraryService,
  themeId: 'dark-academia' | 'pixel-rpg' = 'dark-academia',
): AppContainer {
  return {
    libraryService,
    themeService: new ThemeService({
      preferencePort: { loadSelectedTheme: () => themeId, saveSelectedTheme: () => {} },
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
        version: '0.25.0',
        buildId: 'test',
        releasedAt: '2026-12-30T00:00:00.000Z',
        installedAt: '2026-12-30T00:00:00.000Z',
        updatedAt: null,
        previousVersion: null,
      }),
    },
    appUpdater: {
      checkForUpdate: vi.fn(async () => ({ status: 'up_to_date' as const })),
    },
    coverCache: {
      getCachedUrl: () => null,
      resolveCoverUrl: vi.fn(async () => null),
      prefetchCovers: vi.fn(async () => undefined),
      clear: vi.fn(async () => undefined),
    },
    isPreview: false,
  };
}

function Harness({
  bookId,
  onParentRender,
}: {
  bookId: string;
  onParentRender?: () => void;
}) {
  const library = useLibrary();
  onParentRender?.();
  const book = library.books.find((b) => b.id === bookId)!;
  return <ReadingProgressControls book={book} />;
}

describe('ReadingProgressControls', () => {
  afterEach(() => {
    cleanup();
  });

  it('renders only the controllable range slider without a separate static progress bar in both themes', () => {
    for (const themeId of ['dark-academia', 'pixel-rpg'] as const) {
      const service = createRealLibraryService();
      const res = service.ingestManualBook({
        title: 'Dune',
        authors: ['Frank Herbert'],
        pageCount: 412,
      });
      if (res.status !== 'ingested') throw new Error('Expected ingested book');
      service.setReadingStatus(res.book.id, 'reading');

      const { container } = render(
        <AppProvider container={createTestContainer(service, themeId)}>
          <Harness bookId={res.book.id} />
        </AppProvider>,
      );

      expect(screen.getByTestId('progress-slider')).toBeTruthy();
      expect(container.querySelector('.theme-xp-bar')).toBeNull();
      expect(container.querySelector('[aria-hidden="true"]')).toBeNull();
      cleanup();
    }
  });

  it('keeps the slider visible and updates it to 100% when clicking Read from unread, percentage, or page progress', () => {
    const service = createRealLibraryService();
    const res = service.ingestManualBook({
      title: 'The Left Hand of Darkness',
      authors: ['Ursula K. Le Guin'],
      pageCount: 304,
    });
    if (res.status !== 'ingested') throw new Error('Expected ingested book');

    render(
      <AppProvider container={createTestContainer(service)}>
        <Harness bookId={res.book.id} />
      </AppProvider>,
    );

    // From unread -> Read
    fireEvent.click(screen.getByTestId('reading-status-read'));
    expect(screen.getByTestId('reading-status-read').getAttribute('aria-pressed')).toBe('true');
    const slider = screen.getByTestId('progress-slider') as HTMLInputElement;
    expect(slider.value).toBe('100');
    expect(screen.getByTestId('progress-slider-value').textContent).toBe('100%');
    expect(screen.getByTestId('reading-progress-summary').textContent).toBe('100%');

    // From page-based reading (150 / 304) -> Read
    fireEvent.change(screen.getByTestId('progress-page-input'), {
      target: { value: '150' },
    });
    expect(screen.getByTestId('reading-status-reading').getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(screen.getByTestId('reading-status-read'));
    expect(screen.getByTestId('reading-status-read').getAttribute('aria-pressed')).toBe('true');
    expect(slider.value).toBe('100');
    expect(screen.getByTestId('progress-slider-value').textContent).toBe('100%');
    expect((screen.getByTestId('progress-page-input') as HTMLInputElement).value).toBe('304');
    expect(screen.getByTestId('reading-progress-summary').textContent).toBe('p. 304 / 304 (100%)');
  });

  it('defers service commits and parent re-renders during slider drag, updates DOM refs live, activates Read at 100%, and commits once on release', () => {
    const service = createRealLibraryService();
    const res = service.ingestManualBook({
      title: 'Designing Data-Intensive Applications',
      authors: ['Martin Kleppmann'],
      pageCount: 616,
    });
    if (res.status !== 'ingested') throw new Error('Expected ingested book');
    service.updateReadingProgress(res.book.id, { unit: 'percentage', value: 10 });

    const updateSpy = vi.spyOn(service, 'updateReadingProgress');
    const onParentRender = vi.fn();

    render(
      <AppProvider container={createTestContainer(service)}>
        <Harness bookId={res.book.id} onParentRender={onParentRender} />
      </AppProvider>,
    );

    const rendersBeforeDrag = onParentRender.mock.calls.length;
    const slider = screen.getByTestId('progress-slider') as HTMLInputElement;
    const pageInput = screen.getByTestId('progress-page-input') as HTMLInputElement;

    fireEvent.pointerDown(slider);
    fireEvent.input(slider, { target: { value: '25' } });
    fireEvent.input(slider, { target: { value: '50' } });
    fireEvent.input(slider, { target: { value: '75' } });

    expect(updateSpy).not.toHaveBeenCalled();
    expect(onParentRender.mock.calls.length).toBe(rendersBeforeDrag);
    expect(screen.getByTestId('progress-slider-value').textContent).toBe('75%');
    expect(screen.getByTestId('reading-progress-summary').textContent).toBe('75%');
    expect(pageInput.value).toBe('462');

    // Dragging to 100% activates Read preview immediately, still without committing
    fireEvent.input(slider, { target: { value: '100' } });
    expect(updateSpy).not.toHaveBeenCalled();
    expect(screen.getByTestId('reading-status-read').getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByTestId('progress-slider-value').textContent).toBe('100%');
    expect(pageInput.value).toBe('616');

    // Releasing commits once and keeps slider visible at 100%
    fireEvent.pointerUp(slider);
    expect(updateSpy).toHaveBeenCalledTimes(1);
    expect(updateSpy).toHaveBeenCalledWith(res.book.id, { unit: 'percentage', value: 100 });
    expect(service.getBookLocation(res.book.id)?.book.reading.status).toBe('read');
    expect(screen.getByTestId('reading-status-read').getAttribute('aria-pressed')).toBe('true');
    expect((screen.getByTestId('progress-slider') as HTMLInputElement).value).toBe('100');
  });

  it('switches from Read back to Reading when dragging slider below 100% and persists on release', () => {
    const service = createRealLibraryService();
    const res = service.ingestManualBook({
      title: 'Clean Code',
      authors: ['Robert C. Martin'],
      pageCount: 400,
    });
    if (res.status !== 'ingested') throw new Error('Expected ingested book');
    service.setReadingStatus(res.book.id, 'read');

    const updateSpy = vi.spyOn(service, 'updateReadingProgress');

    render(
      <AppProvider container={createTestContainer(service)}>
        <Harness bookId={res.book.id} />
      </AppProvider>,
    );

    const slider = screen.getByTestId('progress-slider') as HTMLInputElement;
    expect(slider.value).toBe('100');

    fireEvent.pointerDown(slider);
    fireEvent.input(slider, { target: { value: '60' } });
    expect(updateSpy).not.toHaveBeenCalled();
    expect(screen.getByTestId('reading-status-reading').getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByTestId('progress-slider-value').textContent).toBe('60%');

    fireEvent.pointerUp(slider);
    expect(updateSpy).toHaveBeenCalledTimes(1);
    expect(updateSpy).toHaveBeenCalledWith(res.book.id, { unit: 'percentage', value: 60 });
    expect(service.getBookLocation(res.book.id)?.book.reading.status).toBe('reading');
  });

  it('activates Read immediately on non-drag slider change to 100%', () => {
    const service = createRealLibraryService();
    const res = service.ingestManualBook({
      title: 'Refactoring',
      authors: ['Martin Fowler'],
      pageCount: 448,
    });
    if (res.status !== 'ingested') throw new Error('Expected ingested book');
    service.setReadingStatus(res.book.id, 'reading');

    render(
      <AppProvider container={createTestContainer(service)}>
        <Harness bookId={res.book.id} />
      </AppProvider>,
    );

    fireEvent.change(screen.getByTestId('progress-slider'), { target: { value: '100' } });
    expect(screen.getByTestId('reading-status-read').getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByTestId('progress-slider')).toBeTruthy();
    expect((screen.getByTestId('progress-slider') as HTMLInputElement).value).toBe('100');
    expect(service.getBookLocation(res.book.id)?.book.reading.status).toBe('read');
  });

  it('clamps partial page progress between 1% and 99% for a 496-page book', () => {
    const service = createRealLibraryService();
    const res = service.ingestManualBook({
      title: 'Long Book',
      authors: ['Author'],
      pageCount: 496,
    });
    if (res.status !== 'ingested') throw new Error('Expected ingested book');

    render(
      <AppProvider container={createTestContainer(service)}>
        <Harness bookId={res.book.id} />
      </AppProvider>,
    );

    fireEvent.click(screen.getByTestId('reading-status-reading'));
    const slider = screen.getByTestId('progress-slider') as HTMLInputElement;
    const pageInput = screen.getByTestId('progress-page-input');

    // Page 1 / 496 rounds up to 1%
    fireEvent.change(pageInput, { target: { value: '1' } });
    expect(slider.value).toBe('1');
    expect(screen.getByTestId('progress-slider-value').textContent).toBe('1%');
    expect(screen.getByTestId('reading-progress-summary').textContent).toBe('p. 1 / 496 (1%)');
    expect(screen.getByTestId('reading-status-reading').getAttribute('aria-pressed')).toBe('true');

    // Page 495 / 496 stays at 99% and does not mark Read
    fireEvent.change(pageInput, { target: { value: '495' } });
    expect(slider.value).toBe('99');
    expect(screen.getByTestId('progress-slider-value').textContent).toBe('99%');
    expect(screen.getByTestId('reading-progress-summary').textContent).toBe('p. 495 / 496 (99%)');
    expect(screen.getByTestId('reading-status-reading').getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByTestId('reading-status-read').getAttribute('aria-pressed')).toBe('false');

    // Page 496 / 496 reaches 100% and activates Read
    fireEvent.change(pageInput, { target: { value: '496' } });
    expect(slider.value).toBe('100');
    expect(screen.getByTestId('progress-slider-value').textContent).toBe('100%');
    expect(screen.getByTestId('reading-status-read').getAttribute('aria-pressed')).toBe('true');
  });
});
