import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { ThemeService } from '../../../application/ThemeService';
import type { BookClubsService } from '../../../application/BookClubsService';
import { AppProvider } from '../../../composition/AppContext';
import type { AppContainer } from '../../../composition/createAppContainer';
import type { Library, LibraryBook } from '../../../domain/models';
import { AppSidebar } from '../AppSidebar';

function createTestLibrary(): Library {
  const defaultReading = {
    status: 'unread' as const,
    progress: null,
    startedAt: null,
    finishedAt: null,
    updatedAt: null,
  };
  const books: LibraryBook[] = [
    {
      id: 'book-1',
      isbn13: '9780143127741',
      isbn10: null,
      title: 'Designing Data-Intensive Applications',
      authors: ['Martin Kleppmann'],
      coverUrl: null,
      publishedYear: 2017,
      pageCount: null,
      reading: defaultReading,
      placement: { caseId: 'case-1', shelfId: 'shelf-1', position: 1 },
      addedAt: '2026-12-27T10:00:00.000Z',
    },
    {
      id: 'book-2',
      isbn13: '9780134685991',
      isbn10: null,
      title: 'Effective Java',
      authors: ['Joshua Bloch'],
      coverUrl: null,
      publishedYear: 2018,
      pageCount: null,
      reading: defaultReading,
      placement: null,
      addedAt: '2026-12-27T10:05:00.000Z',
    },
  ];

  return {
    id: 'lib-1',
    ownerId: 'local-user',
    name: 'Home Collection',
    defaultCaseName: 'Unorganized',
    cases: [
      {
        id: 'case-1',
        name: 'Living Room Case',
        order: 1,
        shelves: [
          {
            id: 'shelf-1',
            caseId: 'case-1',
            name: 'Top Shelf',
            order: 1,
          },
        ],
      },
    ],
    books,
    createdAt: '2026-12-27T09:00:00.000Z',
    updatedAt: '2026-12-27T10:05:00.000Z',
  };
}

function createTestContainer(library: Library): AppContainer {
  return {
    libraryService: {
      subscribe: () => () => undefined,
      getLibrary: () => library,
    } as unknown as AppContainer['libraryService'],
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
        version: '0.9.0',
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

describe('AppSidebar', () => {
  afterEach(() => {
    cleanup();
  });

  it('renders discrete Library, Scan, Social, Settings, and Feedback rows without Unorganized or Bookcases', () => {
    const library = createTestLibrary();
    const onClose = vi.fn();
    const onNavigateLibrary = vi.fn();
    const onNavigateScan = vi.fn();
    const onNavigateSocial = vi.fn();
    const onNavigateBookClub = vi.fn();
    const onNavigateQrCode = vi.fn();
    const onNavigateSettings = vi.fn();
    const onNavigateFeedback = vi.fn();

    render(
      <AppProvider container={createTestContainer(library)}>
        <AppSidebar
          isOpen={true}
          activeView="library"
          onClose={onClose}
          onNavigateLibrary={onNavigateLibrary}
          onNavigateScan={onNavigateScan}
          onNavigateSocial={onNavigateSocial}
          onNavigateBookClub={onNavigateBookClub}
          onNavigateQrCode={onNavigateQrCode}
          onNavigateSettings={onNavigateSettings}
          onNavigateFeedback={onNavigateFeedback}
        />
      </AppProvider>,
    );

    const sidebar = screen.getByTestId('app-sidebar');
    expect(sidebar.getAttribute('data-state')).toBe('open');
    expect(screen.getByTestId('sidebar-nav-library').textContent).toContain(
      'Home Collection',
    );
    expect(screen.getByTestId('sidebar-nav-library').textContent).toContain('2');
    expect(screen.getByTestId('sidebar-nav-scan').textContent).toContain(
      'Scan',
    );
    expect(screen.getByTestId('sidebar-nav-social').textContent).toContain(
      'Social',
    );
    expect(screen.getByTestId('sidebar-nav-book-club').textContent).toContain(
      'Book Club',
    );
    expect(screen.getByTestId('sidebar-nav-qr-code').textContent).toContain(
      'QR Code',
    );
    expect(screen.getByTestId('sidebar-settings-button').textContent).toContain(
      'Settings',
    );
    expect(screen.getByTestId('sidebar-nav-feedback').textContent).toContain(
      'Feedback',
    );
    expect(
      screen.getByTestId('sidebar-settings-button').getAttribute('aria-current'),
    ).toBeNull();
    expect(
      screen.getByTestId('sidebar-nav-feedback').getAttribute('aria-current'),
    ).toBeNull();

    expect(sidebar.textContent).not.toContain('Unorganized');
    expect(sidebar.textContent).not.toContain('Bookcases');
    expect(sidebar.textContent).not.toContain('Living Room Case');

    fireEvent.click(screen.getByTestId('sidebar-nav-library'));
    expect(onNavigateLibrary).toHaveBeenCalledTimes(1);
    expect(onClose).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByTestId('sidebar-nav-scan'));
    expect(onNavigateScan).toHaveBeenCalledTimes(1);
    expect(onClose).toHaveBeenCalledTimes(2);

    fireEvent.click(screen.getByTestId('sidebar-nav-social'));
    expect(onNavigateSocial).toHaveBeenCalledTimes(1);
    expect(onClose).toHaveBeenCalledTimes(3);

    fireEvent.click(screen.getByTestId('sidebar-nav-book-club'));
    expect(onNavigateBookClub).toHaveBeenCalledTimes(1);
    expect(onClose).toHaveBeenCalledTimes(4);

    fireEvent.click(screen.getByTestId('sidebar-nav-qr-code'));
    expect(onNavigateQrCode).toHaveBeenCalledTimes(1);
    expect(onClose).toHaveBeenCalledTimes(5);

    fireEvent.click(screen.getByTestId('sidebar-settings-button'));
    expect(onNavigateSettings).toHaveBeenCalledTimes(1);
    expect(onClose).toHaveBeenCalledTimes(6);

    fireEvent.click(screen.getByTestId('sidebar-nav-feedback'));
    expect(onNavigateFeedback).toHaveBeenCalledTimes(1);
    expect(onClose).toHaveBeenCalledTimes(7);
  });

  it('renders pending invite badge on Book Club when pendingInviteCount > 0', () => {
    const library = createTestLibrary();
    const inboxState = {
      pendingInviteCount: 1,
      invites: [],
      myClubs: [],
      discoverClubs: [],
      discoverNextCursor: null,
      isLoading: false,
      isLoadingMoreDiscover: false,
      lastError: null,
    };
    const bookClubsService = {
      subscribe: () => () => undefined,
      getInboxState: () => inboxState,
    } as unknown as BookClubsService;

    const container = {
      ...createTestContainer(library),
      bookClubsService,
    };

    render(
      <AppProvider container={container}>
        <AppSidebar
          isOpen={true}
          activeView="book-club"
          onClose={vi.fn()}
          onNavigateLibrary={vi.fn()}
          onNavigateScan={vi.fn()}
          onNavigateSocial={vi.fn()}
          onNavigateBookClub={vi.fn()}
          onNavigateSettings={vi.fn()}
          onNavigateFeedback={vi.fn()}
        />
      </AppProvider>,
    );

    expect(screen.getByTestId('sidebar-book-club-badge').textContent).toBe('1');
    expect(
      screen.getByTestId('sidebar-nav-book-club').getAttribute('aria-current'),
    ).toBe('page');
  });

  it('marks Scan, Settings, and Feedback as current page when active', () => {
    const library = createTestLibrary();
    const { rerender } = render(
      <AppProvider container={createTestContainer(library)}>
        <AppSidebar
          isOpen={true}
          activeView="scan"
          onClose={vi.fn()}
          onNavigateLibrary={vi.fn()}
          onNavigateScan={vi.fn()}
          onNavigateSocial={vi.fn()}
          onNavigateSettings={vi.fn()}
          onNavigateFeedback={vi.fn()}
        />
      </AppProvider>,
    );

    expect(
      screen.getByTestId('sidebar-nav-scan').getAttribute('aria-current'),
    ).toBe('page');
    expect(
      screen.getByTestId('sidebar-nav-library').getAttribute('aria-current'),
    ).toBeNull();

    rerender(
      <AppProvider container={createTestContainer(library)}>
        <AppSidebar
          isOpen={true}
          activeView="settings"
          onClose={vi.fn()}
          onNavigateLibrary={vi.fn()}
          onNavigateScan={vi.fn()}
          onNavigateSocial={vi.fn()}
          onNavigateSettings={vi.fn()}
          onNavigateFeedback={vi.fn()}
        />
      </AppProvider>,
    );

    expect(
      screen.getByTestId('sidebar-settings-button').getAttribute('aria-current'),
    ).toBe('page');
    expect(
      screen.getByTestId('sidebar-nav-scan').getAttribute('aria-current'),
    ).toBeNull();

    rerender(
      <AppProvider container={createTestContainer(library)}>
        <AppSidebar
          isOpen={true}
          activeView="feedback"
          onClose={vi.fn()}
          onNavigateLibrary={vi.fn()}
          onNavigateScan={vi.fn()}
          onNavigateSocial={vi.fn()}
          onNavigateSettings={vi.fn()}
          onNavigateFeedback={vi.fn()}
        />
      </AppProvider>,
    );

    expect(
      screen.getByTestId('sidebar-nav-feedback').getAttribute('aria-current'),
    ).toBe('page');
    expect(
      screen.getByTestId('sidebar-settings-button').getAttribute('aria-current'),
    ).toBeNull();

    rerender(
      <AppProvider container={createTestContainer(library)}>
        <AppSidebar
          isOpen={true}
          activeView="qr-code"
          onClose={vi.fn()}
          onNavigateLibrary={vi.fn()}
          onNavigateScan={vi.fn()}
          onNavigateSocial={vi.fn()}
          onNavigateQrCode={vi.fn()}
          onNavigateSettings={vi.fn()}
          onNavigateFeedback={vi.fn()}
        />
      </AppProvider>,
    );

    expect(
      screen.getByTestId('sidebar-nav-qr-code').getAttribute('aria-current'),
    ).toBe('page');
  });

  it('closes on backdrop click and Escape key', () => {
    const library = createTestLibrary();
    const onClose = vi.fn();

    render(
      <AppProvider container={createTestContainer(library)}>
        <AppSidebar
          isOpen={true}
          activeView="library"
          onClose={onClose}
          onNavigateLibrary={vi.fn()}
          onNavigateScan={vi.fn()}
          onNavigateSocial={vi.fn()}
          onNavigateSettings={vi.fn()}
          onNavigateFeedback={vi.fn()}
        />
      </AppProvider>,
    );

    fireEvent.click(screen.getByTestId('sidebar-backdrop'));
    expect(onClose).toHaveBeenCalledTimes(1);

    fireEvent.keyDown(window, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(2);
  });

  it('moves focus inside on open, traps Tab/Shift+Tab, and restores focus to trigger on close', () => {
    const library = createTestLibrary();
    const container = createTestContainer(library);

    function SidebarTriggerHarness({ isOpen }: { isOpen: boolean }) {
      return (
        <AppProvider container={container}>
          <button type="button" data-testid="sidebar-trigger">
            Toggle
          </button>
          <AppSidebar
            isOpen={isOpen}
            activeView="library"
            onClose={vi.fn()}
            onNavigateLibrary={vi.fn()}
            onNavigateScan={vi.fn()}
            onNavigateSocial={vi.fn()}
            onNavigateSettings={vi.fn()}
            onNavigateFeedback={vi.fn()}
          />
        </AppProvider>
      );
    }

    const { rerender } = render(<SidebarTriggerHarness isOpen={false} />);
    const trigger = screen.getByTestId('sidebar-trigger');
    trigger.focus();

    rerender(<SidebarTriggerHarness isOpen={true} />);

    const firstNav = screen.getByTestId('sidebar-nav-library');
    const lastNav = screen.getByTestId('sidebar-nav-feedback');
    expect(document.activeElement).toBe(firstNav);

    fireEvent.keyDown(document, { key: 'Tab', shiftKey: true });
    expect(document.activeElement).toBe(lastNav);

    fireEvent.keyDown(document, { key: 'Tab', shiftKey: false });
    expect(document.activeElement).toBe(firstNav);

    rerender(<SidebarTriggerHarness isOpen={false} />);
    expect(document.activeElement).toBe(trigger);
  });
});
