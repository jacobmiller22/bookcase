import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { LibraryService } from '../../../application/LibraryService';
import { ThemeService } from '../../../application/ThemeService';
import { AppProvider } from '../../../composition/AppContext';
import type { AppContainer } from '../../../composition/createAppContainer';
import type { CatalogBook, Library } from '../../../domain/models';
import type {
  BarcodeScannerCallbacks,
  BarcodeScannerPort,
  ScannerSession,
} from '../../../ports/BarcodeScannerPort';
import type { BookCatalogPort, CatalogLookupResult, CatalogSearchResult } from '../../../ports/BookCatalogPort';
import type { CoverCachePort } from '../../../ports/CoverCachePort';
import type { LibraryRepositoryPort } from '../../../ports/LibraryRepositoryPort';
import type { ClockPort, IdGeneratorPort } from '../../../ports/SystemPorts';
import { ScanTab } from '../ScanTab';

class MemoryRepository implements LibraryRepositoryPort {
  private readonly store = new Map<string, Library>();
  load(ownerId: string): Library | null {
    return this.store.get(ownerId) ?? null;
  }
  save(library: Library): void {
    this.store.set(library.ownerId, library);
  }
  exportJson(library: Library): string {
    return JSON.stringify(library);
  }
  parseImportJson(json: string): Library {
    return JSON.parse(json) as Library;
  }
}

class FakeCatalog implements BookCatalogPort {
  private readonly books = new Map<string, CatalogBook>();
  seed(book: CatalogBook): void {
    if (book.isbn13) {
      this.books.set(book.isbn13, book);
    }
  }
  async lookupByIsbn(isbn13: string): Promise<CatalogLookupResult> {
    const book = this.books.get(isbn13);
    return book ? { status: 'found', book } : { status: 'not_found' };
  }
  async searchByTitle(): Promise<CatalogSearchResult> {
    return { status: 'ok', books: [] };
  }
}

function createTestHarness() {
  const repository = new MemoryRepository();
  const catalog = new FakeCatalog();
  catalog.seed({
    isbn13: '9781449373320',
    isbn10: '1449373321',
    title: 'Designing Data-Intensive Applications',
    authors: ['Martin Kleppmann'],
    coverUrl: 'https://covers.openlibrary.org/b/id/123-M.jpg',
    publishedYear: 2017,
    pageCount: 616,
    source: 'open-library',
  });

  let idCounter = 0;
  const clock: ClockPort = { nowIso: () => '2026-01-01T00:00:00.000Z' };
  const idGenerator: IdGeneratorPort = {
    nextId: () => {
      idCounter += 1;
      return `id-${idCounter}`;
    },
  };

  const libraryService = new LibraryService({
    repository,
    catalog,
    clock,
    idGenerator,
  });

  let activeCallbacks: BarcodeScannerCallbacks | null = null;
  const stopMock = vi.fn();
  const startMock = vi.fn(
    async (_videoEl: HTMLVideoElement, callbacks: BarcodeScannerCallbacks): Promise<ScannerSession> => {
      activeCallbacks = callbacks;
      return { stop: stopMock };
    },
  );

  const barcodeScanner: BarcodeScannerPort = {
    isSupported: () => true,
    start: startMock,
  };

  const coverCache: CoverCachePort = {
    getCachedUrl: (url) => (url.includes('123-M') ? 'blob:cover-123' : null),
    resolveCoverUrl: async (url) => (url.includes('123-M') ? 'blob:cover-123' : null),
    prefetchCovers: async () => undefined,
    clear: async () => undefined,
  };

  const container: AppContainer = {
    libraryService,
    themeService: new ThemeService({
      preferencePort: { loadSelectedTheme: () => null, saveSelectedTheme: () => {} },
      entitlementPort: {
        getUnlockedThemeIds: () => new Set(['dark-academia', 'pixel-rpg']),
        isThemeUnlocked: () => true,
      },
    }),
    barcodeScanner,
    haptics: {
      unlock: vi.fn(),
      triggerScanSuccess: vi.fn(),
      triggerScanWarning: vi.fn(),
    },
    appMetadata: {
      getMetadata: () => ({
        version: '0.14.0',
        buildId: 'test',
        releasedAt: '2026-01-01T00:00:00.000Z',
        installedAt: '2026-01-01T00:00:00.000Z',
        updatedAt: null,
        previousVersion: null,
      }),
    },
    appUpdater: {
      checkForUpdate: async () => ({ status: 'up_to_date' }),
    },
    coverCache,
    isPreview: false,
  };

  return {
    container,
    libraryService,
    startMock,
    stopMock,
    getCallbacks: () => activeCallbacks,
  };
}

describe('ScanTab', () => {
  afterEach(() => {
    cleanup();
  });

  it('removes filler copy, auto-starts scanning, and shows barcode guide and compact + ISBN button by default', async () => {
    const { container, startMock } = createTestHarness();
    render(
      <AppProvider container={container}>
        <ScanTab
          isScannerPaused={false}
          onShowToast={vi.fn()}
          onOpenDuplicate={vi.fn()}
          onOpenManualBook={vi.fn()}
          onOpenBookDetail={vi.fn()}
          onOrganizeBook={vi.fn()}
        />
      </AppProvider>,
    );

    await waitFor(() => {
      expect(startMock).toHaveBeenCalledTimes(1);
    });
    expect(screen.getByTestId('scan-mode-toggle')).toBeTruthy();
    expect(screen.getByTestId('scan-mode-view').textContent).toContain('View');
    expect(screen.getByTestId('scan-mode-view').getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByTestId('scan-mode-import').textContent).toContain('Auto Add');
    expect(screen.getByTestId('scan-mode-import').getAttribute('aria-pressed')).toBe('false');
    expect(screen.getByTestId('camera-toggle-button').textContent).toContain('Stop Scanning');
    expect(screen.queryByText(/Scan ISBN/i)).toBeNull();
    expect(screen.queryByText(/100% on-device/i)).toBeNull();
    expect(screen.queryByTestId('manual-isbn-form')).toBeNull();
    expect(screen.getByTestId('scanner-barcode-guide')).toBeTruthy();
    expect(screen.getByTestId('open-manual-isbn-button')).toBeTruthy();
    expect(screen.getByTestId('open-manual-isbn-button').textContent).toContain('ISBN');
  });

  it('displays perceived low-confidence ISBN while scanning and clears it when null', async () => {
    const { container, getCallbacks } = createTestHarness();
    render(
      <AppProvider container={container}>
        <ScanTab
          isScannerPaused={false}
          onShowToast={vi.fn()}
          onOpenDuplicate={vi.fn()}
          onOpenManualBook={vi.fn()}
          onOpenBookDetail={vi.fn()}
          onOrganizeBook={vi.fn()}
        />
      </AppProvider>,
    );

    await waitFor(() => {
      expect(getCallbacks()).not.toBeNull();
    });

    expect(screen.getByTestId('scanner-barcode-guide')).toBeTruthy();

    getCallbacks()!.onCandidate?.({
      rawValue: '9781449373320',
      confirmations: 1,
      requiredConfirmations: 3,
    });

    await waitFor(() => {
      expect(screen.getByTestId('low-confidence-isbn').textContent).toContain('9781449373320');
    });

    getCallbacks()!.onCandidate?.(null);

    await waitFor(() => {
      expect(screen.queryByTestId('low-confidence-isbn')).toBeNull();
    });
  });

  it('defaults to View mode: previews scanned book with metadata and Add to Library without mutating library', async () => {
    const { container, getCallbacks, libraryService, startMock } = createTestHarness();
    const onShowToast = vi.fn();
    const onOpenBookDetail = vi.fn();
    const onOrganizeBook = vi.fn();

    render(
      <AppProvider container={container}>
        <ScanTab
          isScannerPaused={false}
          onShowToast={onShowToast}
          onOpenDuplicate={vi.fn()}
          onOpenManualBook={vi.fn()}
          onOpenBookDetail={onOpenBookDetail}
          onOrganizeBook={onOrganizeBook}
        />
      </AppProvider>,
    );

    await waitFor(() => {
      expect(getCallbacks()).not.toBeNull();
    });

    expect((screen.getByTestId('scan-mode-view') as HTMLButtonElement).disabled).toBe(false);
    expect((screen.getByTestId('scan-mode-import') as HTMLButtonElement).disabled).toBe(false);

    getCallbacks()!.onBarcode('9781449373320');

    await waitFor(() => {
      expect(screen.getByTestId('scan-result-summary')).toBeTruthy();
    });

    expect((screen.getByTestId('scan-mode-view') as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByTestId('scan-mode-import') as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByTestId('scan-mode-import'));
    expect(screen.getByTestId('scan-mode-view').getAttribute('aria-pressed')).toBe('true');

    expect(libraryService.getLibrary().books).toHaveLength(0);
    expect(onShowToast).not.toHaveBeenCalled();
    expect(screen.getByTestId('scan-result-isbn').textContent).toContain('9781449373320');
    expect(screen.getByTestId('scan-result-title').textContent).toBe(
      'Designing Data-Intensive Applications',
    );
    expect(screen.getByTestId('scan-result-author').textContent).toBe('Martin Kleppmann');
    expect(screen.getByTestId('scan-result-meta').textContent).toBe('2017 · 616 pages');
    expect(screen.getByTestId('scan-result-add-button').textContent).toContain('Add to Library');
    expect(screen.queryByTestId('scan-result-view-button')).toBeNull();
    expect(screen.queryByTestId('scan-result-organize-button')).toBeNull();

    fireEvent.click(screen.getByTestId('scan-result-add-button'));

    await waitFor(() => {
      expect(libraryService.getLibrary().books).toHaveLength(1);
    });
    expect(onShowToast).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('scan-result-view-button')).toBeTruthy();
    expect(screen.getByTestId('scan-result-organize-button')).toBeTruthy();
    expect((screen.getByTestId('scan-mode-view') as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByTestId('scan-mode-import') as HTMLButtonElement).disabled).toBe(true);

    fireEvent.click(screen.getByTestId('scan-result-view-button'));
    expect(onOpenBookDetail).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByTestId('scan-result-organize-button'));
    expect(onOrganizeBook).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByTestId('scan-result-scan-another-button'));
    await waitFor(() => {
      expect(startMock).toHaveBeenCalledTimes(2);
    });
    expect(screen.queryByTestId('scan-result-summary')).toBeNull();
    expect((screen.getByTestId('scan-mode-view') as HTMLButtonElement).disabled).toBe(false);
    expect((screen.getByTestId('scan-mode-import') as HTMLButtonElement).disabled).toBe(false);
  });

  it('shows owned badge and View in Library in View mode without forcing duplicate sheet, and allows Add to Library duplicate flow', async () => {
    const { container, getCallbacks, libraryService } = createTestHarness();
    await libraryService.scanIsbn('9781449373320');
    const existingId = libraryService.getLibrary().books[0]!.id;

    const onOpenDuplicate = vi.fn();
    const onOpenBookDetail = vi.fn();

    render(
      <AppProvider container={container}>
        <ScanTab
          isScannerPaused={false}
          onShowToast={vi.fn()}
          onOpenDuplicate={onOpenDuplicate}
          onOpenManualBook={vi.fn()}
          onOpenBookDetail={onOpenBookDetail}
          onOrganizeBook={vi.fn()}
        />
      </AppProvider>,
    );

    await waitFor(() => {
      expect(getCallbacks()).not.toBeNull();
    });

    getCallbacks()!.onBarcode('9781449373320');

    await waitFor(() => {
      expect(screen.getByTestId('scan-result-summary')).toBeTruthy();
    });

    expect(onOpenDuplicate).not.toHaveBeenCalled();
    expect(screen.getByTestId('scan-result-owned-badge').textContent).toContain(
      'In library · Unorganized',
    );

    fireEvent.click(screen.getByTestId('scan-result-view-existing-button'));
    expect(onOpenBookDetail).toHaveBeenCalledWith(existingId);

    fireEvent.click(screen.getByTestId('scan-result-add-button'));
    expect(onOpenDuplicate).toHaveBeenCalledTimes(1);

    const addAnother = onOpenDuplicate.mock.calls[0]![2] as () => void;
    addAnother();

    await waitFor(() => {
      expect(libraryService.getLibrary().books).toHaveLength(2);
    });
  });

  it('shows inline lookup miss in View mode with Add Manually and Scan another without auto-opening ManualBookSheet', async () => {
    const { container, getCallbacks } = createTestHarness();
    const onOpenManualBook = vi.fn();

    render(
      <AppProvider container={container}>
        <ScanTab
          isScannerPaused={false}
          onShowToast={vi.fn()}
          onOpenDuplicate={vi.fn()}
          onOpenManualBook={onOpenManualBook}
          onOpenBookDetail={vi.fn()}
          onOrganizeBook={vi.fn()}
        />
      </AppProvider>,
    );

    await waitFor(() => {
      expect(getCallbacks()).not.toBeNull();
    });

    getCallbacks()!.onBarcode('9780306406157');

    await waitFor(() => {
      expect(screen.getByTestId('scan-lookup-miss')).toBeTruthy();
    });

    expect((screen.getByTestId('scan-mode-view') as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByTestId('scan-mode-import') as HTMLButtonElement).disabled).toBe(true);
    expect(onOpenManualBook).not.toHaveBeenCalled();
    expect(screen.getByTestId('scan-lookup-miss').textContent).toContain('9780306406157');

    fireEvent.click(screen.getByTestId('scan-lookup-miss-manual-button'));
    expect(onOpenManualBook).toHaveBeenCalledWith(
      expect.objectContaining({
        initialIsbn: '9780306406157',
      }),
    );
  });

  it('switches to Auto Add mode without restarting camera and auto-adds scanned books', async () => {
    const { container, getCallbacks, startMock } = createTestHarness();
    const onOpenBookDetail = vi.fn();
    const onOrganizeBook = vi.fn();

    render(
      <AppProvider container={container}>
        <ScanTab
          isScannerPaused={false}
          onShowToast={vi.fn()}
          onOpenDuplicate={vi.fn()}
          onOpenManualBook={vi.fn()}
          onOpenBookDetail={onOpenBookDetail}
          onOrganizeBook={onOrganizeBook}
        />
      </AppProvider>,
    );

    await waitFor(() => {
      expect(getCallbacks()).not.toBeNull();
    });

    fireEvent.click(screen.getByTestId('scan-mode-import'));
    expect(screen.getByTestId('scan-mode-import').getAttribute('aria-pressed')).toBe('true');
    expect(startMock).toHaveBeenCalledTimes(1);

    getCallbacks()!.onBarcode('9781449373320');

    await waitFor(() => {
      expect(screen.getByTestId('scan-result-summary')).toBeTruthy();
    });

    expect((screen.getByTestId('scan-mode-view') as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByTestId('scan-mode-import') as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByTestId('scan-result-isbn').textContent).toContain('9781449373320');
    expect(screen.getByTestId('scan-result-title').textContent).toBe(
      'Designing Data-Intensive Applications',
    );
    expect(screen.getByTestId('scan-result-author').textContent).toBe('Martin Kleppmann');
    expect(
      screen.getByTestId('scan-result-book-3d').getAttribute('data-pose'),
    ).toBe('angled');
    expect(
      screen.getByTestId('scan-result-cover').querySelector('[data-testid="book-cover-img"]'),
    ).toBeTruthy();

    fireEvent.click(screen.getByTestId('scan-result-view-button'));
    expect(onOpenBookDetail).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByTestId('scan-result-organize-button'));
    expect(onOrganizeBook).toHaveBeenCalledTimes(1);

    // Verify Scan another clears summary and restarts camera
    fireEvent.click(screen.getByTestId('scan-result-scan-another-button'));
    await waitFor(() => {
      expect(startMock).toHaveBeenCalledTimes(2);
    });
    expect(screen.queryByTestId('scan-result-summary')).toBeNull();
  });

  it('clears scanned book summary if the book is removed from the library', async () => {
    const { container, getCallbacks, libraryService } = createTestHarness();
    render(
      <AppProvider container={container}>
        <ScanTab
          isScannerPaused={false}
          onShowToast={vi.fn()}
          onOpenDuplicate={vi.fn()}
          onOpenManualBook={vi.fn()}
          onOpenBookDetail={vi.fn()}
          onOrganizeBook={vi.fn()}
        />
      </AppProvider>,
    );

    await waitFor(() => {
      expect(getCallbacks()).not.toBeNull();
    });

    fireEvent.click(screen.getByTestId('scan-mode-import'));
    getCallbacks()!.onBarcode('9781449373320');
    await waitFor(() => {
      expect(screen.getByTestId('scan-result-summary')).toBeTruthy();
    });

    const bookId = libraryService.getLibrary().books[0]!.id;
    libraryService.removeBook(bookId);
    await waitFor(() => {
      expect(screen.queryByTestId('scan-result-summary')).toBeNull();
    });
  });

  it('opens + ISBN sheet, shows validation error on invalid ISBN, and ingests valid ISBN in Auto Add mode', async () => {
    const { container, getCallbacks, stopMock } = createTestHarness();
    render(
      <AppProvider container={container}>
        <ScanTab
          isScannerPaused={false}
          onShowToast={vi.fn()}
          onOpenDuplicate={vi.fn()}
          onOpenManualBook={vi.fn()}
          onOpenBookDetail={vi.fn()}
          onOrganizeBook={vi.fn()}
        />
      </AppProvider>,
    );

    await waitFor(() => {
      expect(getCallbacks()).not.toBeNull();
    });

    fireEvent.click(screen.getByTestId('scan-mode-import'));
    fireEvent.click(screen.getByTestId('open-manual-isbn-button'));
    expect(stopMock).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('manual-isbn-sheet')).toBeTruthy();

    fireEvent.change(screen.getByTestId('manual-isbn-input'), {
      target: { value: '12345' },
    });
    fireEvent.click(screen.getByTestId('manual-isbn-submit'));

    await waitFor(() => {
      expect(screen.getByTestId('scan-error')).toBeTruthy();
    });

    fireEvent.change(screen.getByTestId('manual-isbn-input'), {
      target: { value: '9781449373320' },
    });
    fireEvent.click(screen.getByTestId('manual-isbn-submit'));

    await waitFor(() => {
      expect(screen.getByTestId('scan-result-summary')).toBeTruthy();
    });
    expect(screen.queryByTestId('manual-isbn-sheet')).toBeNull();
  });

  it('allows stopping auto-started scanning and restarting it manually', async () => {
    const { container, startMock, stopMock } = createTestHarness();
    render(
      <AppProvider container={container}>
        <ScanTab
          isScannerPaused={false}
          onShowToast={vi.fn()}
          onOpenDuplicate={vi.fn()}
          onOpenManualBook={vi.fn()}
          onOpenBookDetail={vi.fn()}
          onOrganizeBook={vi.fn()}
        />
      </AppProvider>,
    );

    await waitFor(() => {
      expect(startMock).toHaveBeenCalledTimes(1);
      expect(screen.getByTestId('camera-toggle-button').textContent).toContain('Stop Scanning');
    });

    fireEvent.click(screen.getByTestId('camera-toggle-button'));
    expect(stopMock).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('camera-toggle-button').textContent).toContain('Start Scanning');

    fireEvent.click(screen.getByTestId('camera-toggle-button'));
    await waitFor(() => {
      expect(startMock).toHaveBeenCalledTimes(2);
      expect(screen.getByTestId('camera-toggle-button').textContent).toContain('Stop Scanning');
    });
  });

  it('shows starting indicator while camera initializes and stops late-resolving session on unmount', async () => {
    const { container, stopMock } = createTestHarness();
    let resolveStart!: (session: ScannerSession) => void;
    container.barcodeScanner.start = vi.fn(
      () =>
        new Promise<ScannerSession>((resolve) => {
          resolveStart = resolve;
        }),
    );

    const { unmount } = render(
      <AppProvider container={container}>
        <ScanTab
          isScannerPaused={false}
          onShowToast={vi.fn()}
          onOpenDuplicate={vi.fn()}
          onOpenManualBook={vi.fn()}
          onOpenBookDetail={vi.fn()}
          onOrganizeBook={vi.fn()}
        />
      </AppProvider>,
    );

    expect(screen.getByTestId('scanner-starting')).toBeTruthy();
    expect(screen.queryByTestId('camera-toggle-button')).toBeNull();

    unmount();
    resolveStart({ stop: stopMock });

    await waitFor(() => {
      expect(stopMock).toHaveBeenCalledTimes(1);
    });
  });

  it('renders error fallback instead of Stop Scanning when start invokes onError before resolving', async () => {
    const { container, stopMock } = createTestHarness();
    container.barcodeScanner.start = vi.fn(
      async (_videoEl: HTMLVideoElement, callbacks: BarcodeScannerCallbacks) => {
        callbacks.onError({
          code: 'PERMISSION_DENIED',
          message: 'Denied',
        });
        return { stop: stopMock };
      },
    );

    render(
      <AppProvider container={container}>
        <ScanTab
          isScannerPaused={false}
          onShowToast={vi.fn()}
          onOpenDuplicate={vi.fn()}
          onOpenManualBook={vi.fn()}
          onOpenBookDetail={vi.fn()}
          onOrganizeBook={vi.fn()}
        />
      </AppProvider>,
    );

    await waitFor(() => {
      expect(screen.getByTestId('scanner-error')).toBeTruthy();
    });
    expect(screen.getByTestId('camera-toggle-button').textContent).toContain('Retry Scanning');
    expect(screen.queryByText('Stop Scanning')).toBeNull();
    expect(stopMock).toHaveBeenCalledTimes(1);
  });

  it('opens profile when scanning a Bookcase QR code and ignores unrelated QR codes', async () => {
    const { container, startMock, stopMock, getCallbacks } = createTestHarness();
    const onOpenProfile = vi.fn();

    render(
      <AppProvider container={container}>
        <ScanTab
          isScannerPaused={false}
          onShowToast={vi.fn()}
          onOpenDuplicate={vi.fn()}
          onOpenManualBook={vi.fn()}
          onOpenBookDetail={vi.fn()}
          onOrganizeBook={vi.fn()}
          onOpenProfile={onOpenProfile}
        />
      </AppProvider>,
    );

    await waitFor(() => {
      expect(startMock).toHaveBeenCalledTimes(1);
    });

    getCallbacks()?.onQrCode?.('https://example.com/u/not-bookcase');
    expect(onOpenProfile).not.toHaveBeenCalled();
    expect(stopMock).not.toHaveBeenCalled();

    getCallbacks()?.onQrCode?.('https://bookcase.jacobmiller22.com/u/alice');
    expect(stopMock).toHaveBeenCalledTimes(1);
    expect(onOpenProfile).toHaveBeenCalledWith('alice');
  });
});
