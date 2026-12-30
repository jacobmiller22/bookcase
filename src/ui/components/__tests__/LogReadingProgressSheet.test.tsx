import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { AuthService } from '../../../application/AuthService';
import { LibraryService } from '../../../application/LibraryService';
import type { PostsService } from '../../../application/PostsService';
import { ThemeService } from '../../../application/ThemeService';
import { AppProvider } from '../../../composition/AppContext';
import type { AppContainer } from '../../../composition/createAppContainer';
import type { AuthUser } from '../../../domain/auth';
import type { Library } from '../../../domain/models';
import type { AuthPort } from '../../../ports/AuthPort';
import { LogReadingProgressSheet } from '../LogReadingProgressSheet';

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

function createTestContainer(
  libraryService: LibraryService,
  overrides?: {
    authService?: AuthService;
    postsService?: PostsService;
  },
): AppContainer {
  return {
    libraryService,
    authService: overrides?.authService,
    postsService: overrides?.postsService,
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
        version: '0.14.0',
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

describe('LogReadingProgressSheet', () => {
  afterEach(() => {
    cleanup();
  });

  it('shows empty state with Scan CTA when library has no books', () => {
    const service = createRealLibraryService();
    const onNavigateToScan = vi.fn();

    render(
      <AppProvider container={createTestContainer(service)}>
        <LogReadingProgressSheet
          isOpen={true}
          onClose={vi.fn()}
          onNavigateToScan={onNavigateToScan}
          onShowToast={vi.fn()}
        />
      </AppProvider>,
    );

    expect(screen.getByTestId('log-progress-empty')).toBeTruthy();
    fireEvent.click(screen.getByTestId('log-progress-empty-scan'));
    expect(onNavigateToScan).toHaveBeenCalledTimes(1);
  });

  it('groups Currently Reading before Other Books, filters by search, and logs progress with Done toast', () => {
    const service = createRealLibraryService();
    const unreadRes = service.ingestManualBook({
      title: 'Designing Data-Intensive Applications',
      authors: ['Martin Kleppmann'],
      pageCount: 616,
    });
    const readingRes = service.ingestManualBook({
      title: 'Effective Java',
      authors: ['Joshua Bloch'],
      pageCount: 416,
    });
    if (unreadRes.status !== 'ingested' || readingRes.status !== 'ingested') {
      throw new Error('Expected ingested books');
    }
    service.updateReadingProgress(readingRes.book.id, {
      unit: 'page',
      current: 100,
      total: 416,
    });

    const onClose = vi.fn();
    const onShowToast = vi.fn();

    render(
      <AppProvider container={createTestContainer(service)}>
        <LogReadingProgressSheet
          isOpen={true}
          onClose={onClose}
          onNavigateToScan={vi.fn()}
          onShowToast={onShowToast}
        />
      </AppProvider>,
    );

    const readingSection = screen.getByTestId('log-progress-reading-section');
    const otherSection = screen.getByTestId('log-progress-other-section');
    expect(readingSection.textContent).toContain('Effective Java');
    expect(readingSection.textContent).toContain('p. 100 / 416 (24%)');
    expect(otherSection.textContent).toContain('Designing Data-Intensive Applications');

    // Search filtering
    const searchInput = screen.getByTestId('log-progress-search');
    fireEvent.change(searchInput, { target: { value: 'Kleppmann' } });
    expect(screen.queryByTestId('log-progress-reading-section')).toBeNull();
    expect(screen.getByTestId('log-progress-other-section').textContent).toContain(
      'Designing Data-Intensive Applications',
    );

    // Select unread book -> progress inputs are immediately visible (alwaysShowProgressInputs)
    fireEvent.click(screen.getByTestId(`log-progress-book-${unreadRes.book.id}`));
    expect(screen.getByTestId('log-progress-controls')).toBeTruthy();

    fireEvent.change(screen.getByTestId('progress-page-input'), {
      target: { value: '150' },
    });

    expect(screen.getByTestId('reading-progress-summary').textContent).toBe(
      'p. 150 / 616 (24%)',
    );
    expect(
      screen.getByTestId('reading-status-reading').getAttribute('aria-pressed'),
    ).toBe('true');

    fireEvent.click(screen.getByTestId('log-progress-done'));
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(onShowToast).toHaveBeenCalledWith(
      'Updated progress for "Designing Data-Intensive Applications"',
    );
  });

  it('supports Back navigation and fires Done toast only after progress is updated', () => {
    const service = createRealLibraryService();
    const res = service.ingestManualBook({
      title: 'The Pragmatic Programmer',
      authors: ['Andy Hunt'],
      pageCount: 352,
    });
    if (res.status !== 'ingested') {
      throw new Error('Expected ingested book');
    }

    const onClose = vi.fn();
    const onShowToast = vi.fn();

    render(
      <AppProvider container={createTestContainer(service)}>
        <LogReadingProgressSheet
          isOpen={true}
          onClose={onClose}
          onNavigateToScan={vi.fn()}
          onShowToast={onShowToast}
        />
      </AppProvider>,
    );

    fireEvent.click(screen.getByTestId(`log-progress-book-${res.book.id}`));
    fireEvent.click(screen.getByTestId('log-progress-back'));
    expect(screen.getByTestId('log-progress-search')).toBeTruthy();

    fireEvent.click(screen.getByTestId(`log-progress-book-${res.book.id}`));
    fireEvent.change(screen.getByTestId('progress-slider'), {
      target: { value: '40' },
    });
    expect(screen.getByTestId('reading-progress-summary').textContent).toBe('40%');

    fireEvent.click(screen.getByTestId('log-progress-done'));
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(onShowToast).toHaveBeenCalledWith(
      'Updated progress for "The Pragmatic Programmer"',
    );
  });

  it('publishes an activity post with note and visibility when signed in and share toggle is on', async () => {
    const service = createRealLibraryService();
    const res = service.ingestManualBook({
      title: 'Dune',
      authors: ['Frank Herbert'],
      pageCount: 400,
    });
    if (res.status !== 'ingested') {
      throw new Error('Expected ingested book');
    }

    const aliceUser: AuthUser = {
      id: 'dev-alice',
      handle: 'alice',
      displayName: 'Alice Reader',
      avatarUrl: null,
      bio: '',
      visibility: 'public',
      onboardedAt: '2026-01-01T00:00:00.000Z',
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
    };
    const authPort: AuthPort = {
      getSession: async () => ({
        authenticated: true,
        user: aliceUser,
        needsOnboarding: false,
        providers: { google: false, dev: true },
      }),
      startOAuthSignIn: vi.fn(),
      devLogin: vi.fn(),
      completeOnboarding: vi.fn(),
      updateProfile: vi.fn(),
      logout: vi.fn(),
      deleteAccount: vi.fn(),
    };
    const authService = new AuthService(authPort);
    const publishPost = vi.fn(async () => ({}));
    const postsService = {
      getFeedState: () => ({
        posts: [],
        nextCursor: null,
        isLoading: false,
        isLoadingMore: false,
        lastError: null,
      }),
      subscribe: () => () => {},
      publishPost,
    } as unknown as PostsService;

    render(
      <AppProvider
        container={createTestContainer(service, { authService, postsService })}
      >
        <LogReadingProgressSheet
          isOpen={true}
          onClose={vi.fn()}
          onNavigateToScan={vi.fn()}
          onShowToast={vi.fn()}
        />
      </AppProvider>,
    );

    await waitFor(() => {
      expect(authService.getState().status).toBe('signed_in');
    });

    fireEvent.click(screen.getByTestId(`log-progress-book-${res.book.id}`));
    expect(screen.getByTestId('log-progress-share-section')).toBeTruthy();

    fireEvent.change(screen.getByTestId('progress-slider'), {
      target: { value: '25' },
    });
    fireEvent.change(screen.getByTestId('log-progress-note-input'), {
      target: { value: 'Loving Arrakis' },
    });
    fireEvent.change(screen.getByTestId('log-progress-visibility-select'), {
      target: { value: 'followers' },
    });
    fireEvent.click(screen.getByTestId('log-progress-done'));

    await waitFor(() => {
      expect(publishPost).toHaveBeenCalledTimes(1);
    });
    expect(publishPost).toHaveBeenCalledWith(
      expect.objectContaining({
        note: 'Loving Arrakis',
        visibility: 'followers',
      }),
    );
  });
});
