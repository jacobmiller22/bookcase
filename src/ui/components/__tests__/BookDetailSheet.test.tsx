import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { LibraryService } from '../../../application/LibraryService';
import { ThemeService } from '../../../application/ThemeService';
import { AppProvider } from '../../../composition/AppContext';
import type { AppContainer } from '../../../composition/createAppContainer';
import type { Library } from '../../../domain/models';
import { BookDetailSheet } from '../BookDetailSheet';
import { BottomSheet } from '../BottomSheet';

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
      nowIso: () => '2026-12-27T18:00:00.000Z',
    },
    idGenerator: {
      nextId: () => `id-${++seq}`,
    },
  });
}

function createTestContainer(libraryService: LibraryService): AppContainer {
  return {
    libraryService,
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
        version: '0.17.5',
        buildId: 'test',
        releasedAt: '2026-12-27T00:00:00.000Z',
        installedAt: '2026-12-27T00:00:00.000Z',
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

describe('BookDetailSheet', () => {
  afterEach(() => {
    cleanup();
  });

  it('renders a minus close icon in the top right and invokes onClose when clicked', () => {
    const service = createRealLibraryService();
    const res = service.ingestManualBook({
      title: 'Designing Data-Intensive Applications',
      authors: ['Martin Kleppmann'],
      pageCount: 616,
    });
    if (res.status !== 'ingested') {
      throw new Error('Expected ingested book');
    }

    const onClose = vi.fn();

    render(
      <AppProvider container={createTestContainer(service)}>
        <BookDetailSheet
          bookId={res.book.id}
          onClose={onClose}
          onRequestPlaceOrMove={vi.fn()}
        />
      </AppProvider>,
    );

    const closeButton = screen.getByTestId('book-detail-sheet-close');
    expect(closeButton.getAttribute('aria-label')).toBe('Close');
    expect(closeButton.getAttribute('data-close-icon')).toBe('minus');
    expect(closeButton.querySelector('svg.lucide-minus')).not.toBeNull();
    expect(closeButton.querySelector('svg.lucide-x')).toBeNull();

    fireEvent.click(closeButton);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('keeps the default x close icon on BottomSheet when closeIcon is omitted', () => {
    render(
      <BottomSheet isOpen={true} onClose={vi.fn()} title="Default Sheet" testId="default-sheet">
        <div>Content</div>
      </BottomSheet>,
    );

    const closeButton = screen.getByTestId('default-sheet-close');
    expect(closeButton.getAttribute('data-close-icon')).toBe('x');
    expect(closeButton.querySelector('svg.lucide-x')).not.toBeNull();
    expect(closeButton.querySelector('svg.lucide-minus')).toBeNull();
  });
});
