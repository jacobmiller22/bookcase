import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { LibraryService } from '../../../application/LibraryService';
import { ThemeService } from '../../../application/ThemeService';
import { AppProvider } from '../../../composition/AppContext';
import type { AppContainer } from '../../../composition/createAppContainer';
import {
  addBookToLibrary,
  createCase,
  createEmptyLibrary,
} from '../../../domain/libraryOperations';
import type { Library, LibraryBook } from '../../../domain/models';
import { FriendBookDetailSheet } from '../FriendBookDetailSheet';

function createContainerWithLibrary(initialLibrary?: Library): {
  container: AppContainer;
  libraryService: LibraryService;
  hapticsSuccess: ReturnType<typeof vi.fn>;
} {
  let stored: Library | null = initialLibrary ?? null;
  let seq = 10;
  const libraryService = new LibraryService({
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
    clock: { nowIso: () => '2026-06-01T12:00:00.000Z' },
    idGenerator: { nextId: () => `id-${++seq}` },
  });
  const hapticsSuccess = vi.fn();

  const container: AppContainer = {
    libraryService,
    themeService: new ThemeService({
      preferencePort: { loadSelectedTheme: () => null, saveSelectedTheme: () => {} },
      entitlementPort: {
        getUnlockedThemeIds: () => new Set(['dark-academia']),
        isThemeUnlocked: () => true,
      },
    }),
    barcodeScanner: { isSupported: () => false, start: vi.fn() },
    haptics: {
      unlock: vi.fn(),
      triggerScanSuccess: hapticsSuccess,
      triggerScanWarning: vi.fn(),
    },
    appMetadata: {
      getMetadata: () => ({
        version: '0.34.0',
        buildId: 'test',
        releasedAt: '2026-06-01T00:00:00.000Z',
        installedAt: '2026-06-01T00:00:00.000Z',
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

  return { container, libraryService, hapticsSuccess };
}

function createFriendLibrary(bookOverrides: Partial<LibraryBook> = {}): {
  friendLibrary: Library;
  friendBook: LibraryBook;
} {
  const base = createEmptyLibrary({
    id: 'lib-friend',
    ownerId: 'user-friend',
    name: 'Alice Library',
    now: '2026-01-01T00:00:00.000Z',
  });
  const withBook = addBookToLibrary(base, {
    bookId: 'friend-book-1',
    catalogBook: {
      isbn13: bookOverrides.isbn13 !== undefined ? bookOverrides.isbn13 : '9780441172719',
      isbn10: bookOverrides.isbn10 !== undefined ? bookOverrides.isbn10 : '0441172717',
      title: bookOverrides.title ?? 'Dune',
      authors: bookOverrides.authors ?? ['Frank Herbert'],
      coverUrl: null,
      publishedYear: 1965,
      pageCount: 412,
      source: 'manual',
    },
    now: '2026-01-01T00:00:00.000Z',
  });
  return { friendLibrary: withBook, friendBook: withBook.books[0]! };
}

describe('FriendBookDetailSheet', () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('shows Add to My Library and Ask to Borrow for unowned books and adds on tap', () => {
    const { container, libraryService, hapticsSuccess } =
      createContainerWithLibrary();
    const { friendLibrary, friendBook } = createFriendLibrary();
    const onShowToast = vi.fn();
    const onOpenMyBookDetail = vi.fn();
    const onOrganizeMyBook = vi.fn();

    render(
      <AppProvider container={container}>
        <FriendBookDetailSheet
          book={friendBook}
          library={friendLibrary}
          ownerHandle="alice"
          ownerDisplayName="Alice Reader"
          onClose={vi.fn()}
          onShowToast={onShowToast}
          onOpenMyBookDetail={onOpenMyBookDetail}
          onOrganizeMyBook={onOrganizeMyBook}
        />
      </AppProvider>,
    );

    expect(screen.queryByTestId('friend-book-in-library-badge')).toBeNull();
    expect(screen.getByTestId('friend-book-add-to-library')).toBeTruthy();
    expect(screen.getByTestId('friend-book-ask-to-borrow')).toBeTruthy();

    fireEvent.click(screen.getByTestId('friend-book-add-to-library'));

    expect(libraryService.getLibrary().books).toHaveLength(1);
    const saved = libraryService.getLibrary().books[0]!;
    expect(saved.title).toBe('Dune');
    expect(saved.reading.status).toBe('unread');
    expect(saved.placement).toBeNull();
    expect(hapticsSuccess).toHaveBeenCalledTimes(1);
    expect(onShowToast).toHaveBeenCalledWith(
      'Saved "Dune" to Unorganized',
      saved.id,
    );

    expect(screen.getByTestId('friend-book-in-library-badge').textContent).toContain(
      'Added to your library',
    );
    expect(screen.getByTestId('friend-book-your-copy-card')).toBeTruthy();
    expect(screen.getByTestId('friend-book-organize-my-copy')).toBeTruthy();
    expect(screen.getByTestId('friend-book-view-in-library')).toBeTruthy();
    expect(screen.queryByTestId('friend-book-add-to-library')).toBeNull();
  });

  it('detects pre-existing copy by ISBN-13 and shows Organize + View when unorganized', () => {
    const base = createEmptyLibrary({
      id: 'lib-local',
      ownerId: 'local-user',
      name: 'My Library',
      now: '2026-01-01T00:00:00.000Z',
    });
    const myLib = addBookToLibrary(base, {
      bookId: 'my-dune',
      catalogBook: {
        isbn13: '9780441172719',
        isbn10: null,
        title: 'Dune (Deluxe Edition)',
        authors: ['Frank Herbert'],
        coverUrl: null,
        publishedYear: 1965,
        pageCount: 412,
        source: 'manual',
      },
      now: '2026-01-01T00:00:00.000Z',
    });
    const { container } = createContainerWithLibrary(myLib);
    const { friendLibrary, friendBook } = createFriendLibrary();
    const onClose = vi.fn();
    const onOpenMyBookDetail = vi.fn();
    const onOrganizeMyBook = vi.fn();

    render(
      <AppProvider container={container}>
        <FriendBookDetailSheet
          book={friendBook}
          library={friendLibrary}
          ownerHandle="alice"
          onClose={onClose}
          onOpenMyBookDetail={onOpenMyBookDetail}
          onOrganizeMyBook={onOrganizeMyBook}
        />
      </AppProvider>,
    );

    expect(screen.getByTestId('friend-book-in-library-badge').textContent).toContain(
      'Already in your library',
    );
    expect(screen.queryByTestId('friend-book-add-to-library')).toBeNull();

    fireEvent.click(screen.getByTestId('friend-book-organize-my-copy'));
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(onOrganizeMyBook).toHaveBeenCalledWith(myLib.books[0]);

    fireEvent.click(screen.getByTestId('friend-book-view-in-library'));
    expect(onClose).toHaveBeenCalledTimes(2);
    expect(onOpenMyBookDetail).toHaveBeenCalledWith('my-dune');
  });

  it('detects pre-existing shelved copy by title + author fallback and shows only View in My Library', () => {
    let myLib = createEmptyLibrary({
      id: 'lib-local',
      ownerId: 'local-user',
      name: 'My Library',
      now: '2026-01-01T00:00:00.000Z',
    });
    myLib = createCase(myLib, {
      id: 'case-1',
      name: 'Living Room',
      initialShelfNames: ['Top'],
      shelfIds: ['shelf-1'],
      now: '2026-01-01T00:00:00.000Z',
    });
    myLib = addBookToLibrary(myLib, {
      bookId: 'my-dune-shelved',
      catalogBook: {
        isbn13: null,
        isbn10: null,
        title: 'dune',
        authors: ['Frank Herbert'],
        coverUrl: null,
        publishedYear: 1965,
        pageCount: 412,
        source: 'manual',
      },
      target: { caseId: 'case-1', shelfId: 'shelf-1' },
      now: '2026-01-01T00:00:00.000Z',
    });

    const { container } = createContainerWithLibrary(myLib);
    const { friendLibrary, friendBook } = createFriendLibrary();

    render(
      <AppProvider container={container}>
        <FriendBookDetailSheet
          book={friendBook}
          library={friendLibrary}
          ownerHandle="alice"
          onClose={vi.fn()}
          onOpenMyBookDetail={vi.fn()}
          onOrganizeMyBook={vi.fn()}
        />
      </AppProvider>,
    );

    expect(screen.getByTestId('friend-book-in-library-badge').textContent).toContain(
      'Already in your library',
    );
    expect(screen.getByTestId('friend-book-your-copy-card').textContent).toContain(
      'Living Room › Top',
    );
    expect(screen.queryByTestId('friend-book-organize-my-copy')).toBeNull();
    expect(screen.getByTestId('friend-book-view-in-library')).toBeTruthy();
  });

  it('uses navigator.share for Ask to Borrow when available, else falls back to clipboard', async () => {
    const { container } = createContainerWithLibrary();
    const { friendLibrary, friendBook } = createFriendLibrary();
    const onShowToast = vi.fn();

    const shareMock = vi.fn(async () => undefined);
    Object.defineProperty(navigator, 'share', {
      configurable: true,
      value: shareMock,
    });

    const { rerender } = render(
      <AppProvider container={container}>
        <FriendBookDetailSheet
          book={friendBook}
          library={friendLibrary}
          ownerHandle="alice"
          ownerDisplayName="Alice Reader"
          onClose={vi.fn()}
          onShowToast={onShowToast}
        />
      </AppProvider>,
    );

    fireEvent.click(screen.getByTestId('friend-book-ask-to-borrow'));
    await waitFor(() => {
      expect(shareMock).toHaveBeenCalledWith({
        title: 'Borrow "Dune"',
        text: 'Hey Alice Reader, could I borrow "Dune" by Frank Herbert from your bookcase?',
      });
    });

    Object.defineProperty(navigator, 'share', {
      configurable: true,
      value: undefined,
    });
    const writeTextMock = vi.fn(async () => undefined);
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText: writeTextMock },
    });

    rerender(
      <AppProvider container={container}>
        <FriendBookDetailSheet
          book={friendBook}
          library={friendLibrary}
          ownerHandle="alice"
          ownerDisplayName="Alice Reader"
          onClose={vi.fn()}
          onShowToast={onShowToast}
        />
      </AppProvider>,
    );

    fireEvent.click(screen.getByTestId('friend-book-ask-to-borrow'));
    await waitFor(() => {
      expect(writeTextMock).toHaveBeenCalledWith(
        'Hey Alice Reader, could I borrow "Dune" by Frank Herbert from your bookcase?',
      );
    });
    expect(screen.getByTestId('friend-book-ask-to-borrow').textContent).toContain(
      'Borrow Request Copied',
    );
    expect(onShowToast).toHaveBeenCalledWith('Copied borrow request message');
  });

  it('hides Add to My Library and Ask to Borrow when viewing own profile', () => {
    const base = createEmptyLibrary({
      id: 'lib-local',
      ownerId: 'local-user',
      name: 'My Library',
      now: '2026-01-01T00:00:00.000Z',
    });
    const myLib = addBookToLibrary(base, {
      bookId: 'friend-book-1',
      catalogBook: {
        isbn13: '9780441172719',
        isbn10: '0441172717',
        title: 'Dune',
        authors: ['Frank Herbert'],
        coverUrl: null,
        publishedYear: 1965,
        pageCount: 412,
        source: 'manual',
      },
      now: '2026-01-01T00:00:00.000Z',
    });

    const { container } = createContainerWithLibrary(myLib);
    const { friendLibrary, friendBook } = createFriendLibrary();

    render(
      <AppProvider container={container}>
        <FriendBookDetailSheet
          book={friendBook}
          library={friendLibrary}
          ownerHandle="alice"
          isOwnProfile
          onClose={vi.fn()}
          onOpenMyBookDetail={vi.fn()}
        />
      </AppProvider>,
    );

    expect(screen.queryByTestId('friend-book-in-library-badge')).toBeNull();
    expect(screen.queryByTestId('friend-book-add-to-library')).toBeNull();
    expect(screen.queryByTestId('friend-book-ask-to-borrow')).toBeNull();
    expect(screen.getByTestId('friend-book-view-in-library')).toBeTruthy();
  });
});
