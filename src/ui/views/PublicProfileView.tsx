import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  Check,
  Copy,
  Globe,
  Lock,
  UserCheck,
  UserPlus,
  Clock,
} from 'lucide-react';
import {
  useAuth,
  usePostsService,
  useSocialService,
} from '../../composition/AppContext';
import type { ActivityPost } from '../../domain/posts';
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
}

export const PublicProfileView: React.FC<PublicProfileViewProps> = ({
  handle,
  onBack,
  onOpenSettings,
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

  if (isLoading) {
    return (
      <div
        className="flex min-h-[60dvh] items-center justify-center px-6 py-12"
        data-testid="public-profile-loading"
      >
        <p className="type-body font-medium text-slate-500">
          Loading @{handle}...
        </p>
      </div>
    );
  }

  if (errorCode === 'USER_NOT_FOUND' || !profile) {
    return (
      <div
        className="flex min-h-[60dvh] flex-col items-center justify-center px-6 py-12 text-center"
        data-testid="public-profile-not-found"
      >
        <h2 className="type-title text-slate-900">
          Reader not found
        </h2>
        <p className="type-body mt-1 text-slate-600">
          {errorMessage ?? `No profile found for @${handle}.`}
        </p>
        <button
          type="button"
          onClick={onBack}
          data-testid="public-profile-back-button"
          className="type-control mt-5 flex min-h-[44px] items-center gap-1.5 rounded-xl bg-slate-900 px-4 text-white hover:bg-slate-800"
        >
          <ArrowLeft className="h-4 w-4" />
          Back
        </button>
      </div>
    );
  }

  return (
    <div
      className="flex flex-1 flex-col bg-[#F2F2F7]"
      data-testid="public-profile-view"
    >
      <div
        className="border-b border-black/[0.06] bg-white px-4 py-4"
        data-testid="public-profile-header"
      >
        <div className="mb-3 flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={onBack}
            data-testid="public-profile-back-button"
            className="type-control-sm flex min-h-[36px] items-center gap-1 rounded-xl px-2.5 text-slate-700 hover:bg-slate-100"
          >
            <ArrowLeft className="h-4 w-4" />
            Back
          </button>

          <button
            type="button"
            onClick={() => void handleCopyLink()}
            data-testid="public-profile-copy-link"
            className="type-control-sm flex min-h-[36px] items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3 text-slate-700 hover:bg-slate-100"
          >
            {copiedLink ? (
              <>
                <Check className="h-3.5 w-3.5 text-emerald-600" />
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

        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0 space-y-0.5">
            <h2
              className="type-title truncate text-slate-900"
              data-testid="public-profile-display-name"
            >
              {profile.displayName}
            </h2>
            <div className="flex flex-wrap items-center gap-1.5">
              <p
                className="type-caption font-semibold text-slate-500"
                data-testid="public-profile-handle"
              >
                @{profile.handle}
              </p>
              {profile.followsViewer && (
                <span
                  data-testid="public-profile-follows-you"
                  className="type-badge rounded-full bg-slate-100 px-2 py-0.5 text-slate-600"
                >
                  Follows you
                </span>
              )}
            </div>
          </div>
          <span
            data-testid="public-profile-visibility-pill"
            className="type-badge inline-flex shrink-0 items-center gap-1 rounded-full bg-slate-100 px-2.5 py-1 text-slate-700"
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
            className="type-caption mt-2 leading-relaxed text-slate-600"
            data-testid="public-profile-bio"
          >
            {profile.bio}
          </p>
        )}

        <div className="type-caption mt-3 flex flex-wrap items-center gap-4 text-slate-600">
          <span data-testid="public-profile-follower-count">
            <strong className="font-semibold text-slate-900">
              {profile.followerCount}
            </strong>{' '}
            {profile.followerCount === 1 ? 'follower' : 'followers'}
          </span>
          <span data-testid="public-profile-following-count">
            <strong className="font-semibold text-slate-900">
              {profile.followingCount}
            </strong>{' '}
            following
          </span>
          {profile.bookCount !== null && (
            <span data-testid="public-profile-book-count">
              <strong className="font-semibold text-slate-900">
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
              className="type-control-sm inline-flex min-h-[38px] items-center rounded-xl bg-slate-100 px-3 text-slate-700"
            >
              Your Profile
            </span>
          ) : auth.status !== 'signed_in' ? (
            <button
              type="button"
              onClick={onOpenSettings}
              data-testid="public-profile-signin-to-follow"
              className="type-control flex min-h-[42px] w-full items-center justify-center gap-1.5 rounded-xl bg-slate-900 px-4 text-white hover:bg-slate-800"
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
              className={`type-control flex min-h-[42px] w-full items-center justify-center gap-1.5 rounded-xl px-4 transition-colors disabled:opacity-40 ${
                profile.relationship === 'following'
                  ? 'border border-slate-300 bg-white text-slate-900 hover:bg-slate-50'
                  : profile.relationship === 'pending'
                    ? 'border border-amber-300 bg-amber-50 text-amber-800 hover:bg-amber-100'
                    : 'bg-slate-900 text-white hover:bg-slate-800'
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
          <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-slate-200/80 text-slate-700">
            <Lock className="h-7 w-7" />
          </div>
          <h3 className="type-title mt-4 text-slate-900">
            This library is private
          </h3>
          <p className="type-caption mt-1 max-w-xs leading-relaxed text-slate-600">
            {profile.relationship === 'pending'
              ? `Your follow request to @${profile.handle} is pending approval.`
              : `Follow @${profile.handle} to see their bookshelves and reading activity.`}
          </p>
        </div>
      ) : (
        <div className="flex flex-1 flex-col">
          {remoteLibrary && (
            <div
              className="grid grid-cols-3 divide-x divide-slate-200 border-b border-black/[0.06] bg-white py-2.5 text-center"
              data-testid="public-profile-reading-stats"
            >
              <div>
                <p className="type-item font-bold tabular-nums text-slate-900">
                  {remoteLibrary.readingStats.total}
                </p>
                <p className="type-badge font-medium text-slate-500">Books</p>
              </div>
              <div>
                <p className="type-item font-bold tabular-nums text-slate-900">
                  {remoteLibrary.readingStats.reading}
                </p>
                <p className="type-badge font-medium text-slate-500">
                  Reading
                </p>
              </div>
              <div>
                <p className="type-item font-bold tabular-nums text-slate-900">
                  {remoteLibrary.readingStats.read}
                </p>
                <p className="type-badge font-medium text-slate-500">
                  Finished
                </p>
              </div>
            </div>
          )}

          <div
            role="tablist"
            aria-label="Profile sections"
            className="grid grid-cols-2 border-b border-black/[0.06] bg-white px-4 py-2"
          >
            <button
              type="button"
              role="tab"
              aria-selected={profileTab === 'shelves'}
              onClick={() => setProfileTab('shelves')}
              data-testid="public-profile-tab-shelves"
              className={`type-control-sm min-h-[36px] rounded-xl transition-colors ${
                profileTab === 'shelves'
                  ? 'bg-slate-900 text-white'
                  : 'text-slate-600 hover:text-slate-900'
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
              className={`type-control-sm min-h-[36px] rounded-xl transition-colors ${
                profileTab === 'activity'
                  ? 'bg-slate-900 text-white'
                  : 'text-slate-600 hover:text-slate-900'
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
                <p className="type-caption py-8 text-center font-medium text-slate-500">
                  Loading activity...
                </p>
              ) : userPosts.length === 0 ? (
                <div
                  className="rounded-2xl border border-black/[0.06] bg-white p-6 text-center"
                  data-testid="public-profile-activity-empty"
                >
                  <p className="type-body font-medium text-slate-700">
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
                      className="type-control-sm min-h-[42px] w-full rounded-xl border border-slate-300 bg-white text-slate-800"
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
              <p className="type-body text-slate-500">
                @{profile.handle} hasn&apos;t synced any books yet.
              </p>
            </div>
          )}

          <FriendBookDetailSheet
            book={selectedBook}
            library={remoteLibrary?.library ?? null}
            onClose={() => setSelectedBookId(null)}
          />
        </div>
      )}
    </div>
  );
};
