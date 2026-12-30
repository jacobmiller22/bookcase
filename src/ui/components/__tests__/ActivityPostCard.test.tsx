import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { ThemeService } from '../../../application/ThemeService';
import { AppProvider } from '../../../composition/AppContext';
import type { AppContainer } from '../../../composition/createAppContainer';
import type { ActivityPost } from '../../../domain/posts';
import { ActivityPostCard } from '../ActivityPostCard';

const TEST_CONTAINER: AppContainer = {
  libraryService: {} as AppContainer['libraryService'],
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
      version: '0.27.0',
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
  coverCache: {
    getCachedUrl: () => null,
    resolveCoverUrl: vi.fn(async () => null),
    prefetchCovers: vi.fn(async () => undefined),
    clear: vi.fn(async () => undefined),
  },
  isPreview: false,
};

const SAMPLE_POST: ActivityPost = {
  id: 'post-1',
  author: {
    id: 'dev-alice',
    handle: 'alice',
    displayName: 'Alice Reader',
    avatarUrl: null,
    bio: '',
    visibility: 'public',
    relationship: 'self',
    followsViewer: false,
  },
  type: 'reading_progress',
  libraryId: 'lib-1',
  libraryBookId: 'book-1',
  book: {
    title: 'Dune',
    authors: ['Frank Herbert'],
    coverUrl: null,
    isbn13: '9780441172719',
    pageCount: 400,
  },
  payload: {
    type: 'reading_progress',
    from: { unit: 'page', current: 40, total: 400 },
    to: { unit: 'page', current: 100, total: 400 },
    deltaPages: 60,
    deltaPct: 15,
  },
  note: 'Arrakis worldbuilding is incredible.',
  visibility: 'followers',
  clientSessionKey: 'book-1:reading_progress:1',
  createdAt: new Date().toISOString(),
  updatedAt: new Date().toISOString(),
};

describe('ActivityPostCard', () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('renders author, headline, note, visibility pill, and author edit/delete controls', async () => {
    const onOpenProfile = vi.fn();
    const onUpdate = vi.fn(async () => SAMPLE_POST);
    const onDelete = vi.fn(async () => undefined);

    render(
      <AppProvider container={TEST_CONTAINER}>
        <ActivityPostCard
          post={SAMPLE_POST}
          isAuthor={true}
          onOpenProfile={onOpenProfile}
          onUpdate={onUpdate}
          onDelete={onDelete}
        />
      </AppProvider>,
    );

    expect(screen.getByTestId('post-headline').textContent).toContain('60');
    expect(screen.getByTestId('post-note').textContent).toBe(
      'Arrakis worldbuilding is incredible.',
    );
    expect(screen.getByTestId('post-visibility-post-1').textContent).toContain(
      'Followers',
    );

    fireEvent.click(screen.getByTestId('post-author-post-1'));
    expect(onOpenProfile).toHaveBeenCalledWith('alice');

    fireEvent.click(screen.getByTestId('post-edit-button-post-1'));
    fireEvent.change(screen.getByTestId('post-edit-note-input-post-1'), {
      target: { value: 'Updated note' },
    });
    fireEvent.click(screen.getByTestId('post-edit-save-post-1'));

    await waitFor(() => {
      expect(onUpdate).toHaveBeenCalledWith('post-1', {
        note: 'Updated note',
        visibility: 'followers',
      });
    });

    fireEvent.click(screen.getByTestId('post-delete-button-post-1'));
    await waitFor(() => {
      expect(onDelete).toHaveBeenCalledWith('post-1');
    });
  });
});
