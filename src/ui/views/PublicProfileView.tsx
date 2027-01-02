import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  Check,
  Copy,
  Globe,
  Lock,
  QrCode,
  UserCheck,
  UserPlus,
  Clock,
} from 'lucide-react';
import {
  useAuth,
  usePostsService,
  useSocialService,
} from '../../composition/AppContext';
import type { LibraryBook } from '../../domain/models';
import {
  applyOptimisticReactionToggle,
  buildBookFromPostSnapshot,
  type ActivityPost,
  type ReactionKind,
} from '../../domain/posts';
import {
  buildProfilePath,
  type RemoteUserLibrary,
  type UserProfileDetail,
} from '../../domain/social';
import { ApiClientError } from '../../ports/AuthPort';
import { ActivityPostCard } from '../components/ActivityPostCard';
import { FriendBookDetailSheet } from '../components/FriendBookDetailSheet';
import { LibraryShelfView } from '../components/LibraryShelfView';

interface PublicProfileViewProps {
  readonly handle: string;
  readonly onBack: () => void;
  readonly onOpenSettings?: () => void;
  readonly onOpenQrCode?: () => void;
  readonly onShowToast?: (message: string, bookId?: string) => void;
  readonly onOpenMyBookDetail?: (bookId: string) => void;
  readonly onOrganizeMyBook?: (book: LibraryBook) => void;
}

export const PublicProfileView: React.FC<PublicProfileViewProps> = ({
  handle,
  onBack,
  onOpenSettings,
  onOpenQrCode,
  onShowToast,
  onOpenMyBookDetail,
  onOrganizeMyBook,
}) => {
  const auth = useAuth();
  const socialService = useSocialService();
  const postsService = usePostsService();

  const [profile, setProfile] = useState<UserProfileDetail | null>(null);
  const [remoteLibrary, setRemoteLibrary] = useState<RemoteUserLibrary | null>(
    null,
  );
  const [profileTab, setProfileTab] = useState<'shelves' | 'activity'>(
    'shelves',
  );
  const [userPosts, setUserPosts] = useState<readonly ActivityPost[]>([]);
  const [postsCursor, setPostsCursor] = useState<string | null>(null);
  const [isLoadingPosts, setIsLoadingPosts] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [errorCode, setErrorCode] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isFollowBusy, setIsFollowBusy] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);
  const [selectedBookId, setSelectedBookId] = useState<string | null>(null);
  const [selectedPostBook, setSelectedPostBook] = useState<LibraryBook | null>(
    null,
  );

  const loadProfileAndLibrary = useCallback(
    async (signal?: AbortSignal) => {
      setIsLoading(true);
      setErrorCode(null);
      setErrorMessage(null);
      setRemoteLibrary(null);

      try {
        const nextProfile = await socialService.getProfile(handle, signal);
        if (signal?.aborted) return;
        setProfile(nextProfile);

        if (nextProfile.canViewLibrary) {
          const nextLib = await socialService.getUserLibrary(handle, signal);
          if (signal?.aborted) return;
          setRemoteLibrary(nextLib);
        }
      } catch (err) {
        if (signal?.aborted) return;
        if (err instanceof ApiClientError) {
          setErrorCode(err.code);
          setErrorMessage(err.message);
        } else {
          setErrorCode('LOAD_ERROR');
          setErrorMessage(
            err instanceof Error ? err.message : 'Unable to load profile.',
          );
        }
      } finally {
        if (!signal?.aborted) {
          setIsLoading(false);
        }
      }
    },
    [handle, socialService],
  );

  useEffect(() => {
    const controller = new AbortController();
    void loadProfileAndLibrary(controller.signal);
    return () => controller.abort();
  }, [loadProfileAndLibrary, auth.status]);

  useEffect(() => {
    if (profileTab !== 'activity' || !profile?.canViewLibrary) return;
    const controller = new AbortController();
    setIsLoadingPosts(true);
    void postsService
      .getUserPosts(profile.handle, null, 20, controller.signal)
      .then((page) => {
        if (!controller.signal.aborted) {
          setUserPosts(page.posts);
          setPostsCursor(page.nextCursor);
        }
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          setUserPosts([]);
          setPostsCursor(null);
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) {
          setIsLoadingPosts(false);
        }
      });
    return () => controller.abort();
  }, [profileTab, profile?.canViewLibrary, profile?.handle, postsService]);

  const handleFollowToggle = async () => {
    if (!profile || isFollowBusy) return;
    setIsFollowBusy(true);
    try {
      if (
        profile.relationship === 'following' ||
        profile.relationship === 'pending'
      ) {
        await socialService.unfollowUser(profile.handle);
      } else {
        await socialService.followUser(profile.handle);
      }
      await loadProfileAndLibrary();
    } finally {
      setIsFollowBusy(false);
    }
  };

  const handleCopyLink = async () => {
    if (!profile) return;
    const url = `${window.location.origin}${buildProfilePath(profile.handle)}`;
    try {
      await navigator.clipboard?.writeText(url);
      setCopiedLink(true);
      window.setTimeout(() => setCopiedLink(false), 2000);
    } catch {
      setCopiedLink(false);
    }
  };

  const selectedBook = useMemo(() => {
    if (!selectedBookId || !remoteLibrary?.library) return null;
    return (
      remoteLibrary.library.books.find((b) => b.id === selectedBookId) ?? null
    );
  }, [remoteLibrary, selectedBookId]);

  const handleOpenPostBook = (post: ActivityPost) => {
    const books = remoteLibrary?.library?.books ?? [];
    const matched =
      (post.libraryBookId
        ? books.find((b) => b.id === post.libraryBookId)
        : undefined) ??
      (post.book.isbn13
        ? books.find((b) => b.isbn13 === post.book.isbn13)
        : undefined) ??
      null;

    if (matched) {
      setSelectedBookId(matched.id);
      setSelectedPostBook(null);
    } else {
      setSelectedBookId(null);
      setSelectedPostBook(buildBookFromPostSnapshot(post));
    }
  };

  const handleTogglePostReaction = async (
    postId: string,
    reaction: ReactionKind,
    currentlyReacted: boolean,
  ) => {
    const previousPosts = userPosts;
    setUserPosts((prev) =>
      prev.map((p) =>
        p.id === postId
          ? {
              ...p,
              reactions: applyOptimisticReactionToggle(p.reactions, reaction),
            }
          : p,
      ),
    );
    try {
      const serverReactions = await postsService.toggleReaction(
        postId,
        reaction,
        currentlyReacted,
      );
      setUserPosts((prev) =>
        prev.map((p) =>
          p.id === postId ? { ...p, reactions: serverReactions } : p,
        ),
      );
    } catch (err) {
      setUserPosts(previousPosts);
      throw err;
    }
  };

  if (isLoading) {
    return (
      <div
        className="flex min-h-[60dvh] items-center justify-center bg-[var(--theme-bg-canvas)] px-6 py-12"
        data-testid="public-profile-loading"
      >
        <p className="type-body font-medium text-[var(--theme-text-muted)]">
          Loading @{handle}...
        </p>
      </div>
    );
  }

  if (errorCode === 'USER_NOT_FOUND' || !profile) {
    return (
      <div
        className="flex min-h-[60dvh] flex-col items-center justify-center bg-[var(--theme-bg-canvas)] px-6 py-12 text-center"
        data-testid="public-profile-not-found"
      >
        <h2 className="type-title text-[var(--theme-text-primary)]">
          Reader not found
        </h2>
        <p className="type-body mt-1 text-[var(--theme-text-secondary)]">
          {errorMessage ?? `No profile found for @${handle}.`}
        </p>
        <button
          type="button"
          onClick={onBack}
          data-testid="public-profile-back-button"
          className="theme-button-primary type-control mt-5 flex min-h-[44px] items-center gap-1.5 px-4"
        >
          <ArrowLeft className="h-4 w-4" />
          Back
        </button>
      </div>
    );
  }

  return (
    <div
      className="flex flex-1 flex-col bg-[var(--theme-bg-canvas)] text-[var(--theme-text-primary)]"
      data-testid="public-profile-view"
    >
      <div
        className="border-b border-[var(--theme-border-subtle)] bg-[var(--theme-bg-panel)] px-4 py-4"
        data-testid="public-profile-header"
      >
        <div className="mb-3 flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={onBack}
            data-testid="public-profile-back-button"
            className="type-control-sm flex min-h-[36px] items-center gap-1 rounded-[var(--theme-radius-button)] px-2.5 text-[var(--theme-text-secondary)] hover:bg-[var(--theme-bg-elevated)] hover:text-[var(--theme-text-primary)]"
          >
            <ArrowLeft className="h-4 w-4" />
            Back
          </button>

          <div className="flex items-center gap-2">
            {profile.relationship === 'self' && onOpenQrCode && (
              <button
                type="button"
                onClick={onOpenQrCode}
                data-testid="public-profile-qr-code"
                className="theme-button-secondary type-control-sm flex min-h-[36px] items-center gap-1.5 px-3"
              >
                <QrCode className="h-3.5 w-3.5" />
                QR Code
              </button>
            )}
            <button
              type="button"
              onClick={() => void handleCopyLink()}
              data-testid="public-profile-copy-link"
              className="theme-button-secondary type-control-sm flex min-h-[36px] items-center gap-1.5 px-3"
            >
              {copiedLink ? (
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
          </div>
        </div>

        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0 space-y-0.5">
            <h2
              className="type-title truncate text-[var(--theme-text-primary)]"
              data-testid="public-profile-display-name"
            >
              {profile.displayName}
            </h2>
            <div className="flex flex-wrap items-center gap-1.5">
              <p
                className="type-caption font-semibold text-[var(--theme-text-secondary)]"
                data-testid="public-profile-handle"
              >
                @{profile.handle}
              </p>
              {profile.followsViewer && (
                <span
                  data-testid="public-profile-follows-you"
                  className="type-badge rounded-[var(--theme-radius-pill)] border border-[var(--theme-border-subtle)] bg-[var(--theme-bg-elevated)] px-2 py-0.5 text-[var(--theme-text-secondary)]"
                >
                  Follows you
                </span>
              )}
            </div>
          </div>
          <span
            data-testid="public-profile-visibility-pill"
            className="type-badge inline-flex shrink-0 items-center gap-1 rounded-[var(--theme-radius-pill)] border border-[var(--theme-border-subtle)] bg-[var(--theme-bg-elevated)] px-2.5 py-1 text-[var(--theme-text-secondary)]"
          >
            {profile.visibility === 'private' ? (
              <>
                <Lock className="h-3 w-3" />
                Private
              </>
            ) : (
              <>
                <Globe className="h-3 w-3" />
                Public
              </>
            )}
          </span>
        </div>

        {profile.bio && (
          <p
            className="type-caption mt-2 leading-relaxed text-[var(--theme-text-secondary)]"
            data-testid="public-profile-bio"
          >
            {profile.bio}
          </p>
        )}

        <div className="type-caption mt-3 flex flex-wrap items-center gap-4 text-[var(--theme-text-secondary)]">
          <span data-testid="public-profile-follower-count">
            <strong className="font-semibold text-[var(--theme-text-primary)]">
              {profile.followerCount}
            </strong>{' '}
            {profile.followerCount === 1 ? 'follower' : 'followers'}
          </span>
          <span data-testid="public-profile-following-count">
            <strong className="font-semibold text-[var(--theme-text-primary)]">
              {profile.followingCount}
            </strong>{' '}
            following
          </span>
          {profile.bookCount !== null && (
            <span data-testid="public-profile-book-count">
              <strong className="font-semibold text-[var(--theme-text-primary)]">
                {profile.bookCount}
              </strong>{' '}
              {profile.bookCount === 1 ? 'book' : 'books'}
            </span>
          )}
        </div>

        <div className="mt-3.5">
          {profile.relationship === 'self' ? (
            <span
              data-testid="public-profile-self-badge"
              className="type-control-sm inline-flex min-h-[38px] items-center rounded-[var(--theme-radius-button)] border border-[var(--theme-border-subtle)] bg-[var(--theme-bg-elevated)] px-3 text-[var(--theme-text-secondary)]"
            >
              Your Profile
            </span>
          ) : auth.status !== 'signed_in' ? (
            <button
              type="button"
              onClick={onOpenSettings}
              data-testid="public-profile-signin-to-follow"
              className="theme-button-primary type-control flex min-h-[42px] w-full items-center justify-center gap-1.5 px-4"
            >
              <UserPlus className="h-4 w-4" />
              Sign in to Follow
            </button>
          ) : (
            <button
              type="button"
              disabled={isFollowBusy}
              onClick={() => void handleFollowToggle()}
              data-testid="public-profile-follow-button"
              className={`type-control flex min-h-[42px] w-full items-center justify-center gap-1.5 px-4 transition-colors disabled:opacity-40 ${
                profile.relationship === 'following'
                  ? 'theme-button-secondary'
                  : profile.relationship === 'pending'
                    ? 'rounded-[var(--theme-radius-button)] border border-[var(--theme-accent-primary)]/50 bg-[var(--theme-accent-primary)]/15 text-[var(--theme-accent-primary)] hover:bg-[var(--theme-accent-primary)]/20'
                    : 'theme-button-primary'
              }`}
            >
              {profile.relationship === 'following' ? (
                <>
                  <UserCheck className="h-4 w-4" />
                  Following
                </>
              ) : profile.relationship === 'pending' ? (
                <>
                  <Clock className="h-4 w-4" />
                  Requested
                </>
              ) : (
                <>
                  <UserPlus className="h-4 w-4" />
                  {profile.followsViewer ? 'Follow Back' : 'Follow'}
                </>
              )}
            </button>
          )}
        </div>
      </div>

      {!profile.canViewLibrary ? (
        <div
          className="flex flex-1 flex-col items-center justify-center px-6 py-12 text-center"
          data-testid="public-profile-private-lock"
        >
          <div className="theme-card flex h-14 w-14 items-center justify-center text-[var(--theme-accent-primary)]">
            <Lock className="h-7 w-7" />
          </div>
          <h3 className="type-title mt-4 text-[var(--theme-text-primary)]">
            This library is private
          </h3>
          <p className="type-caption mt-1 max-w-xs leading-relaxed text-[var(--theme-text-secondary)]">
            {profile.relationship === 'pending'
              ? `Your follow request to @${profile.handle} is pending approval.`
              : `Follow @${profile.handle} to see their bookshelves and reading activity.`}
          </p>
        </div>
      ) : (
        <div className="flex flex-1 flex-col">
          {remoteLibrary && (
            <div
              className="grid grid-cols-3 divide-x divide-[var(--theme-border-subtle)] border-b border-[var(--theme-border-subtle)] bg-[var(--theme-bg-panel-muted)] py-2.5 text-center"
              data-testid="public-profile-reading-stats"
            >
              <div>
                <p className="type-item font-bold tabular-nums text-[var(--theme-text-primary)]">
                  {remoteLibrary.readingStats.total}
                </p>
                <p className="type-badge font-medium text-[var(--theme-text-muted)]">Books</p>
              </div>
              <div>
                <p className="type-item font-bold tabular-nums text-[var(--theme-text-primary)]">
                  {remoteLibrary.readingStats.reading}
                </p>
                <p className="type-badge font-medium text-[var(--theme-text-muted)]">
                  Reading
                </p>
              </div>
              <div>
                <p className="type-item font-bold tabular-nums text-[var(--theme-text-primary)]">
                  {remoteLibrary.readingStats.read}
                </p>
                <p className="type-badge font-medium text-[var(--theme-text-muted)]">
                  Finished
                </p>
              </div>
            </div>
          )}

          <div
            role="tablist"
            aria-label="Profile sections"
            className="grid grid-cols-2 border-b border-[var(--theme-border-subtle)] bg-[var(--theme-bg-panel-muted)] px-4 py-2"
          >
            <button
              type="button"
              role="tab"
              aria-selected={profileTab === 'shelves'}
              onClick={() => setProfileTab('shelves')}
              data-testid="public-profile-tab-shelves"
              className={`type-control-sm min-h-[36px] rounded-[var(--theme-radius-button)] transition-colors ${
                profileTab === 'shelves'
                  ? 'bg-[var(--theme-accent-primary)] text-[var(--theme-text-inverse)]'
                  : 'text-[var(--theme-text-secondary)] hover:text-[var(--theme-text-primary)]'
              }`}
            >
              Shelves
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={profileTab === 'activity'}
              onClick={() => setProfileTab('activity')}
              data-testid="public-profile-tab-activity"
              className={`type-control-sm min-h-[36px] rounded-[var(--theme-radius-button)] transition-colors ${
                profileTab === 'activity'
                  ? 'bg-[var(--theme-accent-primary)] text-[var(--theme-text-inverse)]'
                  : 'text-[var(--theme-text-secondary)] hover:text-[var(--theme-text-primary)]'
              }`}
            >
              Activity
            </button>
          </div>

          {profileTab === 'activity' ? (
            <div
              className="space-y-3 p-4"
              data-testid="public-profile-activity-panel"
            >
              {isLoadingPosts ? (
                <p className="type-caption py-8 text-center font-medium text-[var(--theme-text-muted)]">
                  Loading activity...
                </p>
              ) : userPosts.length === 0 ? (
                <div
                  className="theme-panel p-6 text-center"
                  data-testid="public-profile-activity-empty"
                >
                  <p className="type-body font-medium text-[var(--theme-text-secondary)]">
                    No activity yet
                  </p>
                </div>
              ) : (
                <>
                  {userPosts.map((post) => (
                    <ActivityPostCard
                      key={post.id}
                      post={post}
                      isAuthor={
                        profile.relationship === 'self' ||
                        (auth.status === 'signed_in' &&
                          auth.user.id === post.author.id)
                      }
                      viewerUserId={
                        auth.status === 'signed_in' ? auth.user.id : null
                      }
                      onOpenBook={handleOpenPostBook}
                      onRequireAuth={onOpenSettings}
                      onToggleReaction={handleTogglePostReaction}
                      onLoadComments={(postId) =>
                        postsService.listComments(postId)
                      }
                      onAddComment={async (postId, input) => {
                        const res = await postsService.addComment(postId, input);
                        setUserPosts((prev) =>
                          prev.map((p) =>
                            p.id === postId
                              ? { ...p, commentCount: res.commentCount }
                              : p,
                          ),
                        );
                        return res;
                      }}
                      onDeleteComment={async (postId, commentId) => {
                        const res = await postsService.deleteComment(
                          postId,
                          commentId,
                        );
                        setUserPosts((prev) =>
                          prev.map((p) =>
                            p.id === postId
                              ? {
                                  ...p,
                                  commentCount: res.commentCount,
                                  topComment: res.topComment,
                                }
                              : p,
                          ),
                        );
                        return res;
                      }}
                      onToggleCommentLike={async (
                        postId,
                        commentId,
                        currentlyLiked,
                      ) => {
                        const res = await postsService.toggleCommentLike(
                          postId,
                          commentId,
                          currentlyLiked,
                        );
                        setUserPosts((prev) =>
                          prev.map((p) =>
                            p.id === postId
                              ? { ...p, topComment: res.topComment }
                              : p,
                          ),
                        );
                        return res;
                      }}
                      onUpdate={
                        profile.relationship === 'self'
                          ? async (postId, input) => {
                              const updated = await postsService.updatePost(
                                postId,
                                input,
                              );
                              setUserPosts((prev) =>
                                prev.map((p) => (p.id === postId ? updated : p)),
                              );
                              return updated;
                            }
                          : undefined
                      }
                      onDelete={
                        profile.relationship === 'self'
                          ? async (postId) => {
                              await postsService.deletePost(postId);
                              setUserPosts((prev) =>
                                prev.filter((p) => p.id !== postId),
                              );
                            }
                          : undefined
                      }
                    />
                  ))}
                  {postsCursor && (
                    <button
                      type="button"
                      onClick={() => {
                        void postsService
                          .getUserPosts(profile.handle, postsCursor, 20)
                          .then((page) => {
                            setUserPosts((prev) => [...prev, ...page.posts]);
                            setPostsCursor(page.nextCursor);
                          });
                      }}
                      data-testid="public-profile-activity-load-more"
                      className="theme-button-secondary type-control-sm min-h-[42px] w-full"
                    >
                      Load More
                    </button>
                  )}
                </>
              )}
            </div>
          ) : remoteLibrary?.library ? (
            <LibraryShelfView
              library={remoteLibrary.library}
              defaultCaseName={
                remoteLibrary.library.defaultCaseName ?? 'Unorganized'
              }
              readOnly
              onOpenBookDetail={(bookId) => setSelectedBookId(bookId)}
            />
          ) : (
            <div
              className="flex flex-1 items-center justify-center px-6 py-12 text-center"
              data-testid="public-profile-empty-library"
            >
              <p className="type-body text-[var(--theme-text-muted)]">
                @{profile.handle} hasn&apos;t synced any books yet.
              </p>
            </div>
          )}

          <FriendBookDetailSheet
            book={selectedBook ?? selectedPostBook}
            library={selectedBook ? (remoteLibrary?.library ?? null) : null}
            ownerHandle={profile.handle}
            ownerDisplayName={profile.displayName}
            isOwnProfile={profile.relationship === 'self'}
            onClose={() => {
              setSelectedBookId(null);
              setSelectedPostBook(null);
            }}
            onShowToast={onShowToast}
            onOpenMyBookDetail={onOpenMyBookDetail}
            onOrganizeMyBook={onOrganizeMyBook}
          />
        </div>
      )}
    </div>
  );
};
