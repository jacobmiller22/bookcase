import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render, screen } from '@testing-library/react';
import { LibraryService } from '../../../application/LibraryService';
import { ThemeService } from '../../../application/ThemeService';
import type { Library } from '../../../domain/models';
import type { LibraryRepositoryPort } from '../../../ports/LibraryRepositoryPort';
import { AppProvider } from '../../../composition/AppContext';
import type { AppContainer } from '../../../composition/createAppContainer';
import type { BookCatalogPort } from '../../../ports/BookCatalogPort';
import { LibrarySearchResults } from '../LibrarySearchResults';

function createContainer(catalog: BookCatalogPort): AppContainer {
  let stored: Library | null = null;
  const repository: LibraryRepositoryPort = {
    load: () => stored,
    save: (lib) => {
      stored = lib;
    },
    exportJson: (lib) => JSON.stringify(lib),
    parseImportJson: (json) => JSON.parse(json) as Library,
  };
  let idCounter = 0;
  const libraryService = new LibraryService({
    repository,
    catalog,
    clock: { nowIso: () => '2026-12-31T00:00:00.000Z' },
    idGenerator: { nextId: () => `id-${++idCounter}` },
  });
  libraryService.ingestManualBook({
    title: 'Dune',
    authors: ['Frank Herbert'],
  });

  return {
    libraryService,
    themeService: new ThemeService({
      preferencePort: { loadSelectedTheme: () => null, saveSelectedTheme: () => {} },
      entitlementPort: {
        getUnlockedThemeIds: () => new Set(['dark-academia', 'pixel-rpg']),
        isThemeUnlocked: () => true,
      },
    }),
    barcodeScanner: { isSupported: () => false, start: vi.fn() },
    haptics: {
      unlock: vi.fn(),
      triggerScanSuccess: vi.fn(),
      triggerScanWarning: vi.fn(),
    },
    appMetadata: {
      getMetadata: () => ({
        version: '0.36.1',
        buildId: 'test',
        releasedAt: '2026-12-31T00:00:00.000Z',
        installedAt: '2026-12-31T00:00:00.000Z',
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

describe('LibrarySearchResults', () => {
  const originalDescriptor = Object.getOwnPropertyDescriptor(
    Navigator.prototype,
    'onLine',
  );

  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
    cleanup();
    if (originalDescriptor) {
      Object.defineProperty(Navigator.prototype, 'onLine', originalDescriptor);
    }
  });

  it('keeps local results working offline, shows friendly offline message, and retries when back online', async () => {
    let onlineValue = false;
    Object.defineProperty(Navigator.prototype, 'onLine', {
      configurable: true,
      get: () => onlineValue,
    });

    const searchByTitle = vi
      .fn<BookCatalogPort['searchByTitle']>()
      .mockResolvedValueOnce({
        status: 'offline_or_error',
        message: 'Failed to fetch',
      })
      .mockResolvedValueOnce({
        status: 'ok',
        books: [
          {
            isbn13: '9780441172719',
            isbn10: '0441172717',
            title: 'Dune Messiah',
            authors: ['Frank Herbert'],
            coverUrl: null,
            publishedYear: 1969,
            pageCount: 256,
            source: 'open-library',
          },
        ],
      });

    const container = createContainer({
      lookupByIsbn: vi.fn(async () => ({ status: 'not_found' as const })),
      searchByTitle,
    });

    render(
      <AppProvider container={container}>
        <LibrarySearchResults
          query="Dune"
          onOpenBookDetail={vi.fn()}
          onShowToast={vi.fn()}
          onOpenShelfPickerForCatalog={vi.fn()}
          onOpenDuplicate={vi.fn()}
          onOpenManualBook={vi.fn()}
        />
      </AppProvider>,
    );

    // Local match renders immediately even while offline
    expect(screen.getByTestId('local-search-results').textContent).toContain('Dune');

    await act(async () => {
      await vi.advanceTimersByTimeAsync(400);
    });

    const errorEl = screen.getByTestId('catalog-error');
    expect(errorEl.textContent).toBe('Offline — online catalog search unavailable');
    expect(errorEl.textContent).not.toContain('Failed to fetch');

    // Coming back online automatically retries catalog search
    await act(async () => {
      onlineValue = true;
      window.dispatchEvent(new Event('online'));
      await vi.advanceTimersByTimeAsync(400);
    });

    expect(screen.queryByTestId('catalog-error')).toBeNull();
    expect(screen.getByTestId('catalog-search-results').textContent).toContain(
      'Dune Messiah',
    );
  });
});
