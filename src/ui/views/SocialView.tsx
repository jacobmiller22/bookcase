import React, { useEffect, useRef, useState } from 'react';
import {
  BookOpen,
  BookOpenCheck,
  Check,
  Clock,
  Copy,
  Lock,
  QrCode,
  RefreshCw,
  Search,
  Share2,
  Sparkles,
  UserCheck,
  UserMinus,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import {
  useAuth,
  useFeedState,
  useLibraryService,
  usePostsService,
  useSocialInbox,
  useSocialService,
} from '../../composition/AppContext';
import type { Library, LibraryBook } from '../../domain/models';
import {
  buildBookFromPostSnapshot,
  type ActivityPost,
} from '../../domain/posts';
import {
  buildProfilePath,
  type DiscoverUserSummary,
} from '../../domain/social';
import { ActivityPostCard } from '../components/ActivityPostCard';
import { FriendBookDetailSheet } from '../components/FriendBookDetailSheet';

export type SocialTabId = 'feed' | 'discover' | 'following' | 'requests';

interface SocialViewProps {
  readonly libraryName: string;
  readonly initialTab?: SocialTabId;
  readonly onBackToLibrary: () => void;
  readonly onOpenSettings?: () => void;
  readonly onOpenProfile?: (handle: string) => void;
  readonly onOpenQrCode?: () => void;
  readonly onLogProgress?: () => void;
  readonly onShowToast?: (message: string, bookId?: string) => void;
  readonly onOpenMyBookDetail?: (bookId: string) => void;
  readonly onOrganizeMyBook?: (book: LibraryBook) => void;
}

export const SocialView: React.FC<SocialViewProps> = ({
  libraryName,
  initialTab = 'feed',
  onBackToLibrary,
  onOpenSettings,
  onOpenProfile,
  onOpenQrCode,
  onLogProgress,
  onShowToast,
  onOpenMyBookDetail,
  onOrganizeMyBook,
}) => {
  const auth = useAuth();
  const libraryService = useLibraryService();
  const socialService = useSocialService();
  const inbox = useSocialInbox();
  const postsService = usePostsService();
  const feedState = useFeedState();

  const [activeTab, setActiveTab] = useState<SocialTabId>(initialTab);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<
    readonly DiscoverUserSummary[]
  >([]);
  const [isSearching, setIsSearching] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [copiedInviteLink, setCopiedInviteLink] = useState(false);
  const [selectedPostBook, setSelectedPostBook] = useState<{
    readonly book: LibraryBook;
    readonly library: Library | null;
    readonly ownerHandle: string;
    readonly ownerDisplayName: string;
    readonly isOwnProfile: boolean;
  } | null>(null);
  const libraryCacheRef = useRef<Map<string, Library | null>>(new Map());
  const bookRequestIdRef = useRef(0);

  useEffect(() => {
    setActiveTab(initialTab);
  }, [initialTab]);

  useEffect(() => {
    if (
      activeTab === 'feed' &&
      auth.status === 'signed_in' &&
      !auth.needsOnboarding
    ) {
      void postsService.refreshFeed();
    }
  }, [activeTab, auth.status, auth.needsOnboarding, postsService]);

  useEffect(() => {
    if (activeTab !== 'discover') return;
    const controller = new AbortController();
    setIsSearching(true);
    const timer = window.setTimeout(() => {
      void socialService
        .searchUsers(searchQuery, 20, controller.signal)
        .then((users) => {
          if (!controller.signal.aborted) {
            setSearchResults(users);
          }
        })
        .catch(() => {
          if (!controller.signal.aborted) {
            setSearchResults([]);
          }
        })
        .finally(() => {
          if (!controller.signal.aborted) {
            setIsSearching(false);
          }
        });
    }, 150);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [activeTab, searchQuery, socialService, auth.status]);

  const handleFollowAction = async (user: DiscoverUserSummary) => {
    if (auth.status !== 'signed_in') {
      onOpenSettings?.();
      return;
    }
    setBusyId(user.id);
    try {
      const result =
        user.relationship === 'following' || user.relationship === 'pending'
          ? await socialService.unfollowUser(user.handle)
          : await socialService.followUser(user.handle);
      setSearchResults((prev) =>
        prev.map((item) =>
          item.id === user.id
            ? { ...item, relationship: result.relationship }
            : item,
        ),
      );
    } finally {
      setBusyId(null);
    }
  };

  const ownHandle =
    auth.status === 'signed_in' && !auth.needsOnboarding ? auth.user.handle : null;
  const showInviteCard =
    Boolean(ownHandle) && !inbox.isLoading && inbox.following.length < 3;
  const canNativeShare =
    typeof navigator !== 'undefined' && typeof navigator.share === 'function';

  const handleCopyInviteLink = async (handle: string) => {
    const url = `${window.location.origin}${buildProfilePath(handle)}`;
    try {
      await navigator.clipboard?.writeText(url);
      setCopiedInviteLink(true);
      onShowToast?.('Profile link copied');
      window.setTimeout(() => setCopiedInviteLink(false), 2000);
    } catch {
      setCopiedInviteLink(false);
    }
  };

  const handleNativeInviteShare = async (handle: string) => {
    const url = `${window.location.origin}${buildProfilePath(handle)}`;
    try {
      await navigator.share({
        title: `Follow @${handle} on Bookcase`,
        text: `Check out my bookshelves on Bookcase (@${handle})`,
        url,
      });
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') {
        return;
      }
      await handleCopyInviteLink(handle);
    }
  };

  const renderInviteCard = () => {
    if (!showInviteCard || !ownHandle || auth.status !== 'signed_in') {
      return null;
    }
    const profilePath = buildProfilePath(ownHandle);
    const displayHost =
      typeof window !== 'undefined' && window.location.host
        ? `${window.location.host}${profilePath}`
        : profilePath;

    return (
      <div
        className="theme-panel space-y-3 p-4"
        data-testid="social-invite-card"
      >
        <div className="flex items-start gap-3">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[var(--theme-radius-button)] border border-[var(--theme-border-subtle)] bg-[var(--theme-bg-elevated)] text-[var(--theme-accent-primary)]">
            <Share2 className="h-4 w-4" />
          </span>
          <div className="min-w-0 flex-1 space-y-0.5">
            <h3 className="type-item text-[var(--theme-text-primary)]">
              Invite Friends
            </h3>
            <p className="type-caption text-[var(--theme-text-secondary)]">
              {auth.user.visibility === 'private'
                ? `Share @${ownHandle} so friends can request to follow your shelves.`
                : `Share @${ownHandle} with reading friends to swap shelves and notes.`}
            </p>
          </div>
        </div>

        <div className="rounded-[var(--theme-radius-input)] border border-[var(--theme-border-subtle)] bg-[var(--theme-bg-input)] px-3 py-2">
          <p
            className="type-mono truncate text-[var(--theme-text-secondary)]"
            data-testid="social-invite-url-preview"
          >
            {displayHost}
          </p>
        </div>

        <div className="flex items-center gap-2">
          {canNativeShare ? (
            <>
              <button
                type="button"
                onClick={() => void handleNativeInviteShare(ownHandle)}
                data-testid="social-invite-share-button"
                className="theme-button-primary type-control-sm flex min-h-[40px] flex-1 items-center justify-center gap-1.5 px-3"
              >
                <Share2 className="h-3.5 w-3.5" />
                Invite Friends
              </button>
              <button
                type="button"
                onClick={() => void handleCopyInviteLink(ownHandle)}
                data-testid="social-invite-copy-link"
                className="theme-button-secondary type-control-sm flex min-h-[40px] shrink-0 items-center justify-center gap-1.5 px-3"
              >
                {copiedInviteLink ? (
                  <>
                    <Check className="h-3.5 w-3.5 text-[var(--theme-status-completed)]" />
                    Copied
                  </>
                ) : (
                  <>
                    <Copy className="h-3.5 w-3.5" />
                    Copy Link
                  </>
                )}
              </button>
            </>
          ) : (
            <button
              type="button"
              onClick={() => void handleCopyInviteLink(ownHandle)}
              data-testid="social-invite-copy-link"
              className="theme-button-primary type-control-sm flex min-h-[40px] w-full items-center justify-center gap-1.5 px-3"
            >
              {copiedInviteLink ? (
                <>
                  <Check className="h-3.5 w-3.5" />
                  Link Copied
                </>
              ) : (
                <>
                  <Copy className="h-3.5 w-3.5" />
                  Share Profile Link
                </>
              )}
            </button>
          )}
        </div>
      </div>
    );
  };

  const findBookInLibrary = (
    lib: Library | null | undefined,
    post: ActivityPost,
  ): LibraryBook | null => {
    if (!lib) return null;
    return (
      (post.libraryBookId
        ? lib.books.find((b) => b.id === post.libraryBookId)
        : undefined) ??
      (post.book.isbn13
        ? lib.books.find((b) => b.isbn13 === post.book.isbn13)
        : undefined) ??
      null
    );
  };

  const handleOpenPostBook = (post: ActivityPost) => {
    const snapshotBook = buildBookFromPostSnapshot(post);
    const isSelf =
      post.author.relationship === 'self' ||
      (auth.status === 'signed_in' && auth.user.id === post.author.id);

    if (isSelf) {
      const localLib =
        typeof libraryService?.getLibrary === 'function'
          ? libraryService.getLibrary()
          : null;
      const matched = findBookInLibrary(localLib, post);
      setSelectedPostBook({
        book: matched ?? snapshotBook,
        library: matched ? localLib : null,
        ownerHandle: post.author.handle,
        ownerDisplayName: post.author.displayName,
        isOwnProfile: isSelf,
      });
      return;
    }

    if (libraryCacheRef.current.has(post.author.handle)) {
      const cachedLib = libraryCacheRef.current.get(post.author.handle) ?? null;
      const matched = findBookInLibrary(cachedLib, post);
      setSelectedPostBook({
        book: matched ?? snapshotBook,
        library: matched ? cachedLib : null,
        ownerHandle: post.author.handle,
        ownerDisplayName: post.author.displayName,
        isOwnProfile: isSelf,
      });
      return;
    }

    const requestId = ++bookRequestIdRef.current;
    setSelectedPostBook({
      book: snapshotBook,
      library: null,
      ownerHandle: post.author.handle,
      ownerDisplayName: post.author.displayName,
      isOwnProfile: isSelf,
    });

    void socialService
      .getUserLibrary(post.author.handle)
      .then((remote) => {
        libraryCacheRef.current.set(post.author.handle, remote.library);
        if (bookRequestIdRef.current !== requestId) return;
        const matched = findBookInLibrary(remote.library, post);
        if (matched) {
          setSelectedPostBook({
            book: matched,
            library: remote.library,
            ownerHandle: post.author.handle,
            ownerDisplayName: post.author.displayName,
            isOwnProfile: isSelf,
          });
        }
      })
      .catch(() => {
        // Snapshot book is already displayed; ignore enrichment errors.
      });
  };
  return (
    <div
      className="flex min-h-full flex-col bg-[var(--theme-bg-canvas)] px-4 py-4 text-[var(--theme-text-primary)]"
      data-testid="social-view"
    >
      <div className="mb-4 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="flex h-8 w-8 items-center justify-center rounded-[var(--theme-radius-button)] border border-[var(--theme-border-subtle)] bg-[var(--theme-bg-elevated)] text-[var(--theme-accent-primary)]">
            <Users className="h-4 w-4" />
          </span>
          <div>
            <h2 className="type-title text-[var(--theme-text-primary)]">
              Social
            </h2>
            {auth.status === 'signed_in' && auth.user.handle ? (
              <p
                className="type-caption font-medium text-[var(--theme-accent-primary)]"
                data-testid="social-signed-in-handle"
              >
                Signed in as @{auth.user.handle}
              </p>
            ) : (
              <p className="type-caption text-[var(--theme-text-secondary)]">
                Browse public readers or sign in to follow
              </p>
            )}
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          {onOpenQrCode && (
            <button
              type="button"
              onClick={onOpenQrCode}
              data-testid="social-open-qr-code"
              className="theme-button-secondary type-control-sm flex min-h-[36px] items-center gap-1.5 px-2.5"
            >
              <QrCode className="h-3.5 w-3.5" />
              QR Code
            </button>
          )}
          <button
            type="button"
            onClick={onBackToLibrary}
            data-testid="social-back-to-library"
            className="type-control-sm min-h-[36px] rounded-[var(--theme-radius-button)] px-3 text-[var(--theme-accent-primary)] hover:bg-[var(--theme-bg-elevated)]"
          >
            Back to {libraryName}
          </button>
        </div>
      </div>

      <div
        role="tablist"
        aria-label="Social sections"
        className="mb-4 grid grid-cols-4 gap-1 rounded-[var(--theme-radius-panel)] border border-[var(--theme-border-subtle)] bg-[var(--theme-bg-panel-muted)] p-1"
      >
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'feed'}
          onClick={() => setActiveTab('feed')}
          data-testid="social-tab-feed"
          className={`type-control-sm min-h-[38px] rounded-[var(--theme-radius-button)] px-2 transition-colors ${
            activeTab === 'feed'
              ? 'bg-[var(--theme-accent-primary)] text-[var(--theme-text-inverse)]'
              : 'text-[var(--theme-text-secondary)] hover:text-[var(--theme-text-primary)]'
          }`}
        >
          Feed
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'discover'}
          onClick={() => setActiveTab('discover')}
          data-testid="social-tab-discover"
          className={`type-control-sm min-h-[38px] rounded-[var(--theme-radius-button)] px-2 transition-colors ${
            activeTab === 'discover'
              ? 'bg-[var(--theme-accent-primary)] text-[var(--theme-text-inverse)]'
              : 'text-[var(--theme-text-secondary)] hover:text-[var(--theme-text-primary)]'
          }`}
        >
          Discover
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'following'}
          onClick={() => setActiveTab('following')}
          data-testid="social-tab-following"
          className={`type-control-sm min-h-[38px] rounded-[var(--theme-radius-button)] px-2 transition-colors ${
            activeTab === 'following'
              ? 'bg-[var(--theme-accent-primary)] text-[var(--theme-text-inverse)]'
              : 'text-[var(--theme-text-secondary)] hover:text-[var(--theme-text-primary)]'
          }`}
        >
          Following ({inbox.following.length})
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'requests'}
          onClick={() => setActiveTab('requests')}
          data-testid="social-tab-requests"
          className={`type-control-sm flex min-h-[38px] items-center justify-center gap-1 rounded-[var(--theme-radius-button)] px-2 transition-colors ${
            activeTab === 'requests'
              ? 'bg-[var(--theme-accent-primary)] text-[var(--theme-text-inverse)]'
              : 'text-[var(--theme-text-secondary)] hover:text-[var(--theme-text-primary)]'
          }`}
        >
          <span>Requests</span>
          {inbox.pendingRequestCount > 0 && (
            <span
              data-testid="social-requests-badge"
              className={`type-badge rounded-[var(--theme-radius-pill)] px-1.5 py-0.5 font-bold ${
                activeTab === 'requests'
                  ? 'bg-[var(--theme-bg-canvas)] text-[var(--theme-accent-primary)]'
                  : 'bg-[var(--theme-accent-primary)] text-[var(--theme-text-inverse)]'
              }`}
            >
              {inbox.pendingRequestCount}
            </span>
          )}
        </button>
      </div>

      {activeTab === 'feed' && (
        <div className="space-y-3" data-testid="social-feed-panel">
          {auth.status !== 'signed_in' ? (
            <div className="theme-panel p-6 text-center">
              <p className="type-item text-[var(--theme-text-primary)]">
                Sign in to see your reading feed
              </p>
              <p className="type-caption mt-1 text-[var(--theme-text-secondary)]">
                Follow friends in Discover to see their reading progress and
                notes.
              </p>
              {onOpenSettings && (
                <button
                  type="button"
                  onClick={onOpenSettings}
                  data-testid="social-feed-sign-in-cta"
                  className="theme-button-primary type-control mt-4 min-h-[42px] px-4"
                >
                  Sign in via Settings
                </button>
              )}
            </div>
          ) : (
            <>
              <div className="flex items-center justify-between px-1">
                <span className="type-overline text-[var(--theme-text-muted)]">
                  Recent Activity
                </span>
                <button
                  type="button"
                  disabled={feedState.isLoading}
                  onClick={() => void postsService.refreshFeed()}
                  data-testid="social-feed-refresh"
                  className="type-control-sm flex min-h-[32px] items-center gap-1 rounded-[var(--theme-radius-button)] px-2 text-[var(--theme-text-secondary)] hover:bg-[var(--theme-bg-elevated)] hover:text-[var(--theme-text-primary)] disabled:opacity-40"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  Refresh
                </button>
              </div>

              {feedState.isLoading && feedState.posts.length === 0 ? (
                <p className="type-caption py-6 text-center font-medium text-[var(--theme-text-muted)]">
                  Loading activity feed...
                </p>
              ) : feedState.posts.length === 0 ? (
                <div className="space-y-3">
                  <div
                    className="theme-panel flex flex-col items-center p-6 text-center"
                    data-testid="social-feed-empty"
                  >
                    <span className="flex h-11 w-11 items-center justify-center rounded-[var(--theme-radius-panel)] border border-[var(--theme-border-subtle)] bg-[var(--theme-bg-elevated)] text-[var(--theme-accent-primary)]">
                      <BookOpenCheck className="h-5 w-5" />
                    </span>
                    <p className="type-item mt-3 text-[var(--theme-text-primary)]">
                      No activity yet
                    </p>
                    <p className="type-caption mt-1 max-w-xs text-[var(--theme-text-secondary)]">
                      Share a reading update or follow friends to see what everyone is reading.
                    </p>
                    <div className="mt-4 flex w-full flex-col gap-2 sm:flex-row sm:justify-center">
                      {onLogProgress && (
                        <button
                          type="button"
                          onClick={onLogProgress}
                          data-testid="social-feed-log-progress-cta"
                          className="theme-button-primary type-control-sm flex min-h-[42px] items-center justify-center gap-1.5 px-4"
                        >
                          <BookOpenCheck className="h-4 w-4" />
                          Log a Progress Note
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => setActiveTab('discover')}
                        data-testid="social-feed-discover-cta"
                        className="theme-button-secondary type-control-sm flex min-h-[42px] items-center justify-center gap-1.5 px-4"
                      >
                        <Search className="h-4 w-4" />
                        Discover Readers
                      </button>
                    </div>
                  </div>
                  {renderInviteCard()}
                </div>
              ) : (
                <div className="space-y-3" data-testid="social-feed-list">
                  {feedState.posts.map((post) => (
                    <ActivityPostCard
                      key={post.id}
                      post={post}
                      isAuthor={
                        post.author.relationship === 'self' ||
                        post.author.id === auth.user.id
                      }
                      viewerUserId={auth.user.id}
                      onOpenProfile={onOpenProfile}
                      onOpenBook={handleOpenPostBook}
                      onRequireAuth={onOpenSettings}
                      onToggleReaction={(postId, reaction, currentlyReacted) =>
                        postsService.toggleReaction(
                          postId,
                          reaction,
                          currentlyReacted,
                        )
                      }
                      onLoadComments={(postId) =>
                        postsService.listComments(postId)
                      }
                      onAddComment={(postId, input) =>
                        postsService.addComment(postId, input)
                      }
                      onDeleteComment={(postId, commentId) =>
                        postsService.deleteComment(postId, commentId)
                      }
                      onToggleCommentLike={(
                        postId,
                        commentId,
                        currentlyLiked,
                      ) =>
                        postsService.toggleCommentLike(
                          postId,
                          commentId,
                          currentlyLiked,
                        )
                      }
                      onUpdate={(postId, input) =>
                        postsService.updatePost(postId, input)
                      }
                      onDelete={(postId) => postsService.deletePost(postId)}
                    />
                  ))}
                  {feedState.nextCursor && (
                    <button
                      type="button"
                      disabled={feedState.isLoadingMore}
                      onClick={() => void postsService.loadMoreFeed()}
                      data-testid="social-feed-load-more"
                      className="theme-button-secondary type-control-sm min-h-[42px] w-full disabled:opacity-40"
                    >
                      {feedState.isLoadingMore ? 'Loading...' : 'Load More'}
                    </button>
                  )}
                  {renderInviteCard()}
                </div>
              )}
            </>
          )}
        </div>
      )}

      {activeTab === 'discover' && (
        <div className="space-y-3" data-testid="social-discover-panel">
          <div className="theme-input flex min-h-[44px] items-center gap-2 px-3 focus-within:border-[var(--theme-accent-primary)]">
            <Search className="h-4 w-4 shrink-0 text-[var(--theme-text-muted)]" />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search readers by @handle or name..."
              data-testid="social-search-input"
              className="type-body w-full bg-transparent text-[var(--theme-text-primary)] placeholder:text-[var(--theme-text-muted)] focus:outline-none"
            />
          </div>

          {searchQuery.trim() === '' && renderInviteCard()}

          {isSearching ? (
            <p className="type-caption py-6 text-center font-medium text-[var(--theme-text-muted)]">
              Searching readers...
            </p>
          ) : searchResults.length === 0 ? (
            <div className="theme-panel p-6 text-center">
              <p className="type-body font-medium text-[var(--theme-text-primary)]">
                No readers found
              </p>
              <p className="type-caption mt-1 text-[var(--theme-text-secondary)]">
                Try another @handle or display name.
              </p>
            </div>
          ) : (
            <div
              className="theme-panel divide-y divide-[var(--theme-border-subtle)] overflow-hidden"
              data-testid="social-search-results"
            >
              {searchResults.map((user) => {
                const hasCommonBooks =
                  user.commonBookCount !== null && user.commonBookCount > 0;
                const hasCurrentlyReading = Boolean(user.currentlyReadingTitle);

                return (
                  <div
                    key={user.id}
                    className="px-4 py-3"
                    data-testid={`social-user-row-${user.handle}`}
                  >
                    <div className="flex items-center justify-between gap-3">
                      <button
                        type="button"
                        onClick={() => onOpenProfile?.(user.handle)}
                        data-testid={`social-open-profile-${user.handle}`}
                        className="min-w-0 flex-1 text-left"
                      >
                        <div className="flex items-center gap-1.5">
                          <span className="type-item truncate text-[var(--theme-text-primary)]">
                            {user.displayName}
                          </span>
                          {user.visibility === 'private' && (
                            <Lock className="h-3 w-3 shrink-0 text-[var(--theme-text-muted)]" />
                          )}
                          {user.followsViewer && (
                            <span
                              data-testid={`social-follows-you-${user.handle}`}
                              className="type-badge shrink-0 rounded-[var(--theme-radius-pill)] border border-[var(--theme-border-subtle)] bg-[var(--theme-bg-elevated)] px-2 py-0.5 text-[var(--theme-text-secondary)]"
                            >
                              Follows you
                            </span>
                          )}
                        </div>
                        <p className="type-caption truncate text-[var(--theme-text-secondary)]">
                          @{user.handle}
                          {user.bookCount !== null && (
                            <span data-testid={`social-user-book-count-${user.handle}`}>
                              {' '}
                              · {user.bookCount}{' '}
                              {user.bookCount === 1 ? 'book' : 'books'}
                            </span>
                          )}
                        </p>
                      </button>

                      <button
                        type="button"
                        disabled={busyId === user.id}
                        onClick={() => void handleFollowAction(user)}
                        data-testid={`social-follow-button-${user.handle}`}
                        className={`type-control-sm flex min-h-[36px] shrink-0 items-center gap-1 px-3 transition-colors disabled:opacity-40 ${
                          user.relationship === 'following'
                            ? 'theme-button-secondary'
                            : user.relationship === 'pending'
                              ? 'rounded-[var(--theme-radius-button)] border border-[var(--theme-accent-primary)]/50 bg-[var(--theme-accent-primary)]/15 text-[var(--theme-accent-primary)]'
                              : 'theme-button-primary'
                        }`}
                      >
                        {user.relationship === 'following' ? (
                          <>
                            <UserCheck className="h-3.5 w-3.5" />
                            Following
                          </>
                        ) : user.relationship === 'pending' ? (
                          <>
                            <Clock className="h-3.5 w-3.5" />
                            Requested
                          </>
                        ) : (
                          <>
                            <UserPlus className="h-3.5 w-3.5" />
                            {user.followsViewer ? 'Follow Back' : 'Follow'}
                          </>
                        )}
                      </button>
                    </div>

                    {(hasCommonBooks || hasCurrentlyReading) && (
                      <div className="mt-2 flex flex-wrap items-center gap-1.5">
                        {hasCommonBooks && (
                          <span
                            data-testid={`social-common-books-${user.handle}`}
                            className="type-badge inline-flex items-center gap-1 rounded-[var(--theme-radius-pill)] border border-[var(--theme-accent-primary)]/40 bg-[var(--theme-accent-primary)]/15 px-2 py-0.5 text-[var(--theme-accent-primary)]"
                          >
                            <Sparkles className="h-3 w-3 shrink-0" />
                            {user.commonBookCount === 1
                              ? '1 book in common'
                              : `${user.commonBookCount} books in common`}
                          </span>
                        )}
                        {hasCurrentlyReading && (
                          <span
                            data-testid={`social-currently-reading-${user.handle}`}
                            className="type-badge inline-flex max-w-full items-center gap-1 rounded-[var(--theme-radius-pill)] border border-[var(--theme-border-subtle)] bg-[var(--theme-bg-elevated)] px-2 py-0.5 text-[var(--theme-text-secondary)]"
                          >
                            <BookOpen className="h-3 w-3 shrink-0 text-[var(--theme-accent-primary)]" />
                            <span className="truncate">
                              Currently reading {user.currentlyReadingTitle}
                            </span>
                          </span>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {activeTab !== 'discover' &&
        activeTab !== 'feed' &&
        auth.status !== 'signed_in' && (
        <div className="theme-panel p-6 text-center">
          <p className="type-item text-[var(--theme-text-primary)]">
            Sign in to connect with readers
          </p>
          <p className="type-caption mt-1 text-[var(--theme-text-secondary)]">
            Your local library stays private on this device until you sign in.
          </p>
          {onOpenSettings && (
            <button
              type="button"
              onClick={onOpenSettings}
              data-testid="social-sign-in-cta"
              className="theme-button-primary type-control mt-4 min-h-[42px] px-4"
            >
              Sign in via Settings
            </button>
          )}
        </div>
      )}

      {activeTab === 'following' && auth.status === 'signed_in' && (
        <div className="space-y-3" data-testid="social-following-panel">
          {inbox.following.length === 0 ? (
            <div className="theme-panel p-6 text-center">
              <p className="type-body font-medium text-[var(--theme-text-primary)]">
                Not following anyone yet
              </p>
              <p className="type-caption mt-1 text-[var(--theme-text-secondary)]">
                Search for readers in Discover to follow their shelves.
              </p>
            </div>
          ) : (
            <div className="theme-panel divide-y divide-[var(--theme-border-subtle)] overflow-hidden">
              {inbox.following.map((user) => (
                <div
                  key={user.id}
                  className="flex items-center justify-between gap-3 px-4 py-3"
                >
                  <button
                    type="button"
                    onClick={() => onOpenProfile?.(user.handle)}
                    className="min-w-0 flex-1 text-left"
                  >
                    <div className="flex items-center gap-1.5">
                      <p className="type-item truncate text-[var(--theme-text-primary)]">
                        {user.displayName}
                      </p>
                      {user.followsViewer && (
                        <span
                          data-testid={`social-follows-you-${user.handle}`}
                          className="type-badge shrink-0 rounded-[var(--theme-radius-pill)] border border-[var(--theme-border-subtle)] bg-[var(--theme-bg-elevated)] px-2 py-0.5 text-[var(--theme-text-secondary)]"
                        >
                          Follows you
                        </span>
                      )}
                    </div>
                    <p className="type-caption truncate text-[var(--theme-text-secondary)]">
                      @{user.handle}
                    </p>
                  </button>
                  <button
                    type="button"
                    onClick={() => void socialService.unfollowUser(user.handle)}
                    data-testid={`social-unfollow-${user.handle}`}
                    className="theme-button-secondary type-control-sm min-h-[36px] px-3"
                  >
                    Unfollow
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {activeTab === 'requests' && auth.status === 'signed_in' && (
        <div className="space-y-5" data-testid="social-requests-panel">
          <section className="space-y-2">
            <h3 className="type-overline px-2 text-[var(--theme-text-muted)]">
              Incoming Requests ({inbox.requests.length})
            </h3>
            {inbox.requests.length === 0 ? (
              <div className="theme-panel type-caption p-4 text-center text-[var(--theme-text-secondary)]">
                No pending follow requests.
              </div>
            ) : (
              <div className="theme-panel divide-y divide-[var(--theme-border-subtle)] overflow-hidden">
                {inbox.requests.map((req) => (
                  <div
                    key={req.follower.id}
                    className="flex items-center justify-between gap-2 px-4 py-3"
                    data-testid={`social-request-row-${req.follower.handle}`}
                  >
                    <button
                      type="button"
                      onClick={() => onOpenProfile?.(req.follower.handle)}
                      className="min-w-0 flex-1 text-left"
                    >
                      <p className="type-item truncate text-[var(--theme-text-primary)]">
                        {req.follower.displayName}
                      </p>
                      <p className="type-caption truncate text-[var(--theme-text-secondary)]">
                        @{req.follower.handle}
                      </p>
                    </button>
                    <div className="flex shrink-0 gap-1.5">
                      <button
                        type="button"
                        onClick={() =>
                          void socialService.acceptFollowRequest(req.follower.id)
                        }
                        data-testid={`social-accept-request-${req.follower.handle}`}
                        className="theme-button-primary type-control-sm flex min-h-[36px] items-center gap-1 px-3"
                      >
                        <Check className="h-3.5 w-3.5" />
                        Accept
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          void socialService.rejectFollowRequest(req.follower.id)
                        }
                        data-testid={`social-reject-request-${req.follower.handle}`}
                        className="theme-button-secondary type-control-sm flex min-h-[36px] items-center gap-1 px-3"
                      >
                        <X className="h-3.5 w-3.5" />
                        Decline
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>

          <section className="space-y-2">
            <h3 className="type-overline px-2 text-[var(--theme-text-muted)]">
              Sent Requests ({inbox.outgoingRequests.length})
            </h3>
            {inbox.outgoingRequests.length === 0 ? (
              <div className="theme-panel type-caption p-4 text-center text-[var(--theme-text-secondary)]">
                No pending outgoing requests.
              </div>
            ) : (
              <div className="theme-panel divide-y divide-[var(--theme-border-subtle)] overflow-hidden">
                {inbox.outgoingRequests.map((req) => (
                  <div
                    key={req.followee.id}
                    className="flex items-center justify-between gap-2 px-4 py-3"
                    data-testid={`social-outgoing-request-row-${req.followee.handle}`}
                  >
                    <button
                      type="button"
                      onClick={() => onOpenProfile?.(req.followee.handle)}
                      className="min-w-0 flex-1 text-left"
                    >
                      <div className="flex items-center gap-1.5">
                        <span className="type-item truncate text-[var(--theme-text-primary)]">
                          {req.followee.displayName}
                        </span>
                        {req.followee.visibility === 'private' && (
                          <Lock className="h-3 w-3 shrink-0 text-[var(--theme-text-muted)]" />
                        )}
                        {req.followee.followsViewer && (
                          <span
                            data-testid={`social-follows-you-${req.followee.handle}`}
                            className="type-badge shrink-0 rounded-[var(--theme-radius-pill)] border border-[var(--theme-border-subtle)] bg-[var(--theme-bg-elevated)] px-2 py-0.5 text-[var(--theme-text-secondary)]"
                          >
                            Follows you
                          </span>
                        )}
                      </div>
                      <p className="type-caption truncate text-[var(--theme-text-secondary)]">
                        @{req.followee.handle}
                      </p>
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        void socialService.unfollowUser(req.followee.handle)
                      }
                      data-testid={`social-cancel-request-${req.followee.handle}`}
                      className="theme-button-secondary type-control-sm flex min-h-[36px] shrink-0 items-center gap-1 px-3"
                    >
                      <X className="h-3.5 w-3.5" />
                      Cancel
                    </button>
                  </div>
                ))}
              </div>
            )}
          </section>

          <section className="space-y-2">
            <h3 className="type-overline px-2 text-[var(--theme-text-muted)]">
              Followers ({inbox.followers.length})
            </h3>
            {inbox.followers.length === 0 ? (
              <div className="theme-panel type-caption p-4 text-center text-[var(--theme-text-secondary)]">
                No followers yet.
              </div>
            ) : (
              <div className="theme-panel divide-y divide-[var(--theme-border-subtle)] overflow-hidden">
                {inbox.followers.map((follower) => (
                  <div
                    key={follower.id}
                    className="flex items-center justify-between gap-2 px-4 py-3"
                  >
                    <button
                      type="button"
                      onClick={() => onOpenProfile?.(follower.handle)}
                      className="min-w-0 flex-1 text-left"
                    >
                      <p className="type-item truncate text-[var(--theme-text-primary)]">
                        {follower.displayName}
                      </p>
                      <p className="type-caption truncate text-[var(--theme-text-secondary)]">
                        @{follower.handle}
                      </p>
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        void socialService.removeFollower(follower.id)
                      }
                      data-testid={`social-remove-follower-${follower.handle}`}
                      className="theme-button-secondary type-control-sm flex min-h-[36px] items-center gap-1 px-3"
                    >
                      <UserMinus className="h-3.5 w-3.5" />
                      Remove
                    </button>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      )}

      <FriendBookDetailSheet
        book={selectedPostBook?.book ?? null}
        library={selectedPostBook?.library ?? null}
        ownerHandle={selectedPostBook?.ownerHandle}
        ownerDisplayName={selectedPostBook?.ownerDisplayName}
        isOwnProfile={selectedPostBook?.isOwnProfile}
        onClose={() => {
          bookRequestIdRef.current += 1;
          setSelectedPostBook(null);
        }}
        onShowToast={onShowToast}
        onOpenMyBookDetail={onOpenMyBookDetail}
        onOrganizeMyBook={onOrganizeMyBook}
      />
    </div>
  );
};
