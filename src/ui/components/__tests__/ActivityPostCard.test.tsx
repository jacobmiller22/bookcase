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
  reactions: [],
  commentCount: 0,
  topComment: null,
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
    expect(
      screen.getByTestId('post-progress-label-post-1').textContent,
    ).toBe('25% · p. 100/400');

    fireEvent.click(screen.getByTestId('post-author-post-1'));
    expect(onOpenProfile).toHaveBeenCalledWith('alice');

    expect(screen.queryByTestId('post-edit-button-post-1')).toBeNull();
    expect(screen.queryByTestId('post-delete-button-post-1')).toBeNull();

    const menuButton = screen.getByTestId('post-menu-button-post-1');
    expect(menuButton.getAttribute('aria-expanded')).toBe('false');
    fireEvent.click(menuButton);
    expect(menuButton.getAttribute('aria-expanded')).toBe('true');
    expect(screen.getByTestId('post-menu-post-1')).toBeTruthy();

    fireEvent.click(screen.getByTestId('post-edit-button-post-1'));
    expect(screen.queryByTestId('post-menu-post-1')).toBeNull();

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

    fireEvent.click(screen.getByTestId('post-menu-button-post-1'));
    fireEvent.click(screen.getByTestId('post-delete-button-post-1'));
    await waitFor(() => {
      expect(onDelete).toHaveBeenCalledWith('post-1');
    });
  });

  it('closes overflow menu on Escape or outside pointerdown and omits menu for non-authors', () => {
    const onUpdate = vi.fn(async () => SAMPLE_POST);
    const onDelete = vi.fn(async () => undefined);

    const { rerender } = render(
      <AppProvider container={TEST_CONTAINER}>
        <ActivityPostCard
          post={SAMPLE_POST}
          isAuthor={true}
          onUpdate={onUpdate}
          onDelete={onDelete}
        />
      </AppProvider>,
    );

    const menuButton = screen.getByTestId('post-menu-button-post-1');
    fireEvent.click(menuButton);
    expect(screen.getByTestId('post-menu-post-1')).toBeTruthy();

    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByTestId('post-menu-post-1')).toBeNull();

    fireEvent.click(menuButton);
    expect(screen.getByTestId('post-menu-post-1')).toBeTruthy();

    fireEvent.pointerDown(document.body);
    expect(screen.queryByTestId('post-menu-post-1')).toBeNull();

    rerender(
      <AppProvider container={TEST_CONTAINER}>
        <ActivityPostCard
          post={{
            ...SAMPLE_POST,
            author: { ...SAMPLE_POST.author, relationship: 'following' },
          }}
          isAuthor={false}
          onUpdate={onUpdate}
          onDelete={onDelete}
        />
      </AppProvider>,
    );

    expect(screen.queryByTestId('post-menu-button-post-1')).toBeNull();
  });

  it('supports tappable book block, heart/emoji reactions, and threaded comments', async () => {
    const onOpenBook = vi.fn();
    const onToggleReaction = vi.fn(async () => []);
    const onLoadComments = vi.fn(async () => [
      {
        id: 'c-root',
        postId: 'post-1',
        parentCommentId: null,
        author: {
          id: 'dev-bob',
          handle: 'bob_private',
          displayName: 'Bob Private',
          avatarUrl: null,
        },
        body: 'Root comment',
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        likeCount: 0,
        viewerLiked: false,
      },
      {
        id: 'c-reply',
        postId: 'post-1',
        parentCommentId: 'c-root',
        author: {
          id: 'dev-alice',
          handle: 'alice',
          displayName: 'Alice Reader',
          avatarUrl: null,
        },
        body: 'Reply comment',
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        likeCount: 0,
        viewerLiked: false,
      },
    ]);
    const onAddComment = vi.fn(async (_postId, input) => ({
      comment: {
        id: 'c-new',
        postId: 'post-1',
        parentCommentId: input.parentCommentId ?? null,
        author: {
          id: 'dev-alice',
          handle: 'alice',
          displayName: 'Alice Reader',
          avatarUrl: null,
        },
        body: input.body,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        likeCount: 0,
        viewerLiked: false,
      },
      commentCount: 3,
    }));
    const onDeleteComment = vi.fn(async () => ({
      commentCount: 2,
      topComment: null,
    }));
    const onToggleCommentLike = vi.fn(async (_postId, commentId) => ({
      commentId,
      likeCount: 1,
      viewerLiked: true,
      topComment: null,
    }));

    render(
      <AppProvider container={TEST_CONTAINER}>
        <ActivityPostCard
          post={{
            ...SAMPLE_POST,
            reactions: [{ reaction: 'heart', count: 2, viewerReacted: false }],
            commentCount: 2,
            topComment: null,
          }}
          isAuthor={true}
          viewerUserId="dev-alice"
          onOpenBook={onOpenBook}
          onToggleReaction={onToggleReaction}
          onLoadComments={onLoadComments}
          onAddComment={onAddComment}
          onDeleteComment={onDeleteComment}
          onToggleCommentLike={onToggleCommentLike}
        />
      </AppProvider>,
    );

    // No top comment preview when topComment is null even if commentCount > 0
    expect(screen.queryByTestId('post-top-comment-preview-post-1')).toBeNull();

    fireEvent.click(screen.getByTestId('post-book-button-post-1'));
    expect(onOpenBook).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByTestId('post-heart-button-post-1'));
    await waitFor(() => {
      expect(onToggleReaction).toHaveBeenCalledWith('post-1', 'heart', false);
    });

    fireEvent.click(screen.getByTestId('post-reaction-picker-toggle-post-1'));
    fireEvent.click(screen.getByTestId('post-reaction-option-post-1-fire'));
    await waitFor(() => {
      expect(onToggleReaction).toHaveBeenCalledWith('post-1', 'fire', false);
    });

    fireEvent.click(screen.getByTestId('post-comments-toggle-post-1'));
    await waitFor(() => {
      expect(screen.getByTestId('post-comment-c-root')).toBeTruthy();
      expect(screen.getByTestId('post-comment-c-reply')).toBeTruthy();
    });
    expect(screen.queryByTestId('post-comment-reply-context-c-reply')).toBeNull();

    // Replying to a 1st-level reply (c-reply) preserves c-reply as parentCommentId and shows truncated reply-to indicator
    fireEvent.click(screen.getByTestId('post-comment-reply-c-reply'));
    fireEvent.change(screen.getByTestId('post-comment-input-post-1'), {
      target: { value: 'Reply on double-nest' },
    });
    fireEvent.click(screen.getByTestId('post-comment-submit-post-1'));

    await waitFor(() => {
      expect(onAddComment).toHaveBeenCalledWith('post-1', {
        body: 'Reply on double-nest',
        parentCommentId: 'c-reply',
      });
    });

    const contextPill = screen.getByTestId('post-comment-reply-context-c-new');
    expect(contextPill.textContent).toContain('@alice');
    expect(contextPill.textContent).toContain('Reply comment');

    fireEvent.click(screen.getByTestId('post-comment-like-c-root'));
    await waitFor(() => {
      expect(onToggleCommentLike).toHaveBeenCalledWith('post-1', 'c-root', false);
    });

    fireEvent.click(screen.getByTestId('post-comment-delete-c-new'));
    await waitFor(() => {
      expect(onDeleteComment).toHaveBeenCalledWith('post-1', 'c-new');
    });
  });

  it('shows top liked comment preview when topComment is present and expands comments on tap', async () => {
    const onLoadComments = vi.fn(async () => []);
    render(
      <AppProvider container={TEST_CONTAINER}>
        <ActivityPostCard
          post={{
            ...SAMPLE_POST,
            commentCount: 3,
            topComment: {
              id: 'c-top',
              postId: 'post-1',
              parentCommentId: null,
              author: {
                id: 'dev-bob',
                handle: 'bob_private',
                displayName: 'Bob Private',
                avatarUrl: null,
              },
              body: 'Best chapter in the book!',
              createdAt: new Date().toISOString(),
              updatedAt: new Date().toISOString(),
              likeCount: 5,
              viewerLiked: false,
            },
          }}
          viewerUserId="dev-alice"
          onLoadComments={onLoadComments}
        />
      </AppProvider>,
    );

    const preview = screen.getByTestId('post-top-comment-preview-post-1');
    expect(preview.textContent).toContain('Best chapter in the book!');
    expect(preview.textContent).toContain('5');
    expect(preview.textContent).toContain('View all 3 comments');

    fireEvent.click(preview);
    await waitFor(() => {
      expect(onLoadComments).toHaveBeenCalledWith('post-1');
    });
  });
});
