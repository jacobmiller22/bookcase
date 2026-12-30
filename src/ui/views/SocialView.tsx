import React, { useEffect, useState } from 'react';
import {
  Check,
  Clock,
  Lock,
  RefreshCw,
  Search,
  UserCheck,
  UserMinus,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import {
  useAuth,
  useFeedState,
  usePostsService,
  useSocialInbox,
  useSocialService,
} from '../../composition/AppContext';
import type { UserSummary } from '../../domain/social';
import { ActivityPostCard } from '../components/ActivityPostCard';

type SocialTabId = 'feed' | 'discover' | 'following' | 'requests';

interface SocialViewProps {
  readonly libraryName: string;
  readonly onBackToLibrary: () => void;
  readonly onOpenSettings?: () => void;
  readonly onOpenProfile?: (handle: string) => void;
}

export const SocialView: React.FC<SocialViewProps> = ({
  libraryName,
  onBackToLibrary,
  onOpenSettings,
  onOpenProfile,
}) => {
  const auth = useAuth();
  const socialService = useSocialService();
  const inbox = useSocialInbox();
  const postsService = usePostsService();
  const feedState = useFeedState();

  const [activeTab, setActiveTab] = useState<SocialTabId>('feed');
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<readonly UserSummary[]>(
    [],
  );
  const [isSearching, setIsSearching] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);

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

  const handleFollowAction = async (user: UserSummary) => {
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

  return (
    <div
      className="flex min-h-full flex-col bg-[#F2F2F7] px-4 py-4"
      data-testid="social-view"
    >
      <div className="mb-4 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-indigo-50 text-indigo-600">
            <Users className="h-4 w-4" />
          </span>
          <div>
            <h2 className="type-title text-slate-900">
              Social
            </h2>
            {auth.status === 'signed_in' && auth.user.handle ? (
              <p
                className="type-caption font-medium text-indigo-700"
                data-testid="social-signed-in-handle"
              >
                Signed in as @{auth.user.handle}
              </p>
            ) : (
              <p className="type-caption text-slate-500">
                Browse public readers or sign in to follow
              </p>
            )}
          </div>
        </div>

        <button
          type="button"
          onClick={onBackToLibrary}
          data-testid="social-back-to-library"
          className="type-control-sm min-h-[36px] rounded-xl px-3 text-[#007AFF] hover:bg-[#007AFF]/10"
        >
          Back to {libraryName}
        </button>
      </div>

      <div
        role="tablist"
        aria-label="Social sections"
        className="mb-4 grid grid-cols-4 gap-1 rounded-2xl bg-slate-200/80 p-1"
      >
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'feed'}
          onClick={() => setActiveTab('feed')}
          data-testid="social-tab-feed"
          className={`type-control-sm min-h-[38px] rounded-xl px-2 transition-colors ${
            activeTab === 'feed'
              ? 'bg-white text-slate-900 shadow-xs'
              : 'text-slate-600 hover:text-slate-900'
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
          className={`type-control-sm min-h-[38px] rounded-xl px-2 transition-colors ${
            activeTab === 'discover'
              ? 'bg-white text-slate-900 shadow-xs'
              : 'text-slate-600 hover:text-slate-900'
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
          className={`type-control-sm min-h-[38px] rounded-xl px-2 transition-colors ${
            activeTab === 'following'
              ? 'bg-white text-slate-900 shadow-xs'
              : 'text-slate-600 hover:text-slate-900'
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
          className={`type-control-sm flex min-h-[38px] items-center justify-center gap-1 rounded-xl px-2 transition-colors ${
            activeTab === 'requests'
              ? 'bg-white text-slate-900 shadow-xs'
              : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          <span>Requests</span>
          {inbox.pendingRequestCount > 0 && (
            <span
              data-testid="social-requests-badge"
              className="type-badge rounded-full bg-indigo-600 px-1.5 py-0.5 font-bold text-white"
            >
              {inbox.pendingRequestCount}
            </span>
          )}
        </button>
      </div>

      {activeTab === 'feed' && (
        <div className="space-y-3" data-testid="social-feed-panel">
          {auth.status !== 'signed_in' ? (
            <div className="rounded-2xl border border-black/[0.06] bg-white p-6 text-center shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
              <p className="type-item text-slate-900">
                Sign in to see your reading feed
              </p>
              <p className="type-caption mt-1 text-slate-500">
                Follow friends in Discover to see their reading progress and
                notes.
              </p>
              {onOpenSettings && (
                <button
                  type="button"
                  onClick={onOpenSettings}
                  data-testid="social-feed-sign-in-cta"
                  className="type-control mt-4 min-h-[42px] rounded-xl bg-slate-900 px-4 text-white hover:bg-slate-800"
                >
                  Sign in via Settings
                </button>
              )}
            </div>
          ) : (
            <>
              <div className="flex items-center justify-between px-1">
                <span className="type-overline text-slate-500">
                  Recent Activity
                </span>
                <button
                  type="button"
                  disabled={feedState.isLoading}
                  onClick={() => void postsService.refreshFeed()}
                  data-testid="social-feed-refresh"
                  className="type-control-sm flex min-h-[32px] items-center gap-1 rounded-lg px-2 text-slate-600 hover:bg-slate-200/60 disabled:opacity-40"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  Refresh
                </button>
              </div>

              {feedState.isLoading && feedState.posts.length === 0 ? (
                <p className="type-caption py-6 text-center font-medium text-slate-500">
                  Loading activity feed...
                </p>
              ) : feedState.posts.length === 0 ? (
                <div
                  className="rounded-2xl border border-black/[0.06] bg-white p-6 text-center"
                  data-testid="social-feed-empty"
                >
                  <p className="type-body font-medium text-slate-700">
                    No activity yet
                  </p>
                  <p className="type-caption mt-1 text-slate-500">
                    Log reading progress or follow readers in Discover to fill
                    your feed.
                  </p>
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
                      onOpenProfile={onOpenProfile}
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
                      className="type-control-sm min-h-[42px] w-full rounded-xl border border-slate-300 bg-white text-slate-800 hover:bg-slate-50 disabled:opacity-40"
                    >
                      {feedState.isLoadingMore ? 'Loading...' : 'Load More'}
                    </button>
                  )}
                </div>
              )}
            </>
          )}
        </div>
      )}

      {activeTab === 'discover' && (
        <div className="space-y-3" data-testid="social-discover-panel">
          <div className="flex min-h-[44px] items-center gap-2 rounded-2xl border border-black/[0.06] bg-white px-3 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
            <Search className="h-4 w-4 shrink-0 text-slate-400" />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search readers by @handle or name..."
              data-testid="social-search-input"
              className="type-body w-full bg-transparent text-slate-900 placeholder:text-slate-400 focus:outline-none"
            />
          </div>

          {isSearching ? (
            <p className="type-caption py-6 text-center font-medium text-slate-500">
              Searching readers...
            </p>
          ) : searchResults.length === 0 ? (
            <div className="rounded-2xl border border-black/[0.06] bg-white p-6 text-center">
              <p className="type-body font-medium text-slate-700">
                No readers found
              </p>
              <p className="type-caption mt-1 text-slate-500">
                Try another @handle or display name.
              </p>
            </div>
          ) : (
            <div
              className="divide-y divide-slate-200/70 overflow-hidden rounded-2xl border border-black/[0.06] bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04)]"
              data-testid="social-search-results"
            >
              {searchResults.map((user) => (
                <div
                  key={user.id}
                  className="flex items-center justify-between gap-3 px-4 py-3"
                  data-testid={`social-user-row-${user.handle}`}
                >
                  <button
                    type="button"
                    onClick={() => onOpenProfile?.(user.handle)}
                    data-testid={`social-open-profile-${user.handle}`}
                    className="min-w-0 flex-1 text-left"
                  >
                    <div className="flex items-center gap-1.5">
                      <span className="type-item truncate text-slate-900">
                        {user.displayName}
                      </span>
                      {user.visibility === 'private' && (
                        <Lock className="h-3 w-3 shrink-0 text-slate-400" />
                      )}
                      {user.followsViewer && (
                        <span
                          data-testid={`social-follows-you-${user.handle}`}
                          className="type-badge shrink-0 rounded-full bg-slate-100 px-2 py-0.5 text-slate-600"
                        >
                          Follows you
                        </span>
                      )}
                    </div>
                    <p className="type-caption truncate text-slate-500">
                      @{user.handle}
                    </p>
                  </button>

                  <button
                    type="button"
                    disabled={busyId === user.id}
                    onClick={() => void handleFollowAction(user)}
                    data-testid={`social-follow-button-${user.handle}`}
                    className={`type-control-sm flex min-h-[36px] shrink-0 items-center gap-1 rounded-xl px-3 transition-colors disabled:opacity-40 ${
                      user.relationship === 'following'
                        ? 'border border-slate-300 bg-white text-slate-800 hover:bg-slate-50'
                        : user.relationship === 'pending'
                          ? 'border border-amber-300 bg-amber-50 text-amber-800'
                          : 'bg-slate-900 text-white hover:bg-slate-800'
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
              ))}
            </div>
          )}
        </div>
      )}

      {activeTab !== 'discover' &&
        activeTab !== 'feed' &&
        auth.status !== 'signed_in' && (
        <div className="rounded-2xl border border-black/[0.06] bg-white p-6 text-center shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
          <p className="type-item text-slate-900">
            Sign in to connect with readers
          </p>
          <p className="type-caption mt-1 text-slate-500">
            Your local library stays private on this device until you sign in.
          </p>
          {onOpenSettings && (
            <button
              type="button"
              onClick={onOpenSettings}
              data-testid="social-sign-in-cta"
              className="type-control mt-4 min-h-[42px] rounded-xl bg-slate-900 px-4 text-white hover:bg-slate-800"
            >
              Sign in via Settings
            </button>
          )}
        </div>
      )}

      {activeTab === 'following' && auth.status === 'signed_in' && (
        <div className="space-y-3" data-testid="social-following-panel">
          {inbox.following.length === 0 ? (
            <div className="rounded-2xl border border-black/[0.06] bg-white p-6 text-center">
              <p className="type-body font-medium text-slate-700">
                Not following anyone yet
              </p>
              <p className="type-caption mt-1 text-slate-500">
                Search for readers in Discover to follow their shelves.
              </p>
            </div>
          ) : (
            <div className="divide-y divide-slate-200/70 overflow-hidden rounded-2xl border border-black/[0.06] bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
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
                      <p className="type-item truncate text-slate-900">
                        {user.displayName}
                      </p>
                      {user.followsViewer && (
                        <span
                          data-testid={`social-follows-you-${user.handle}`}
                          className="type-badge shrink-0 rounded-full bg-slate-100 px-2 py-0.5 text-slate-600"
                        >
                          Follows you
                        </span>
                      )}
                    </div>
                    <p className="type-caption truncate text-slate-500">
                      @{user.handle}
                    </p>
                  </button>
                  <button
                    type="button"
                    onClick={() => void socialService.unfollowUser(user.handle)}
                    data-testid={`social-unfollow-${user.handle}`}
                    className="type-control-sm min-h-[36px] rounded-xl border border-slate-300 bg-white px-3 text-slate-700 hover:bg-slate-50"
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
            <h3 className="type-overline px-2 text-slate-500">
              Incoming Requests ({inbox.requests.length})
            </h3>
            {inbox.requests.length === 0 ? (
              <div className="type-caption rounded-2xl border border-black/[0.06] bg-white p-4 text-center text-slate-500">
                No pending follow requests.
              </div>
            ) : (
              <div className="divide-y divide-slate-200/70 overflow-hidden rounded-2xl border border-black/[0.06] bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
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
                      <p className="type-item truncate text-slate-900">
                        {req.follower.displayName}
                      </p>
                      <p className="type-caption truncate text-slate-500">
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
                        className="type-control-sm flex min-h-[36px] items-center gap-1 rounded-xl bg-slate-900 px-3 text-white hover:bg-slate-800"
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
                        className="type-control-sm flex min-h-[36px] items-center gap-1 rounded-xl border border-slate-300 bg-white px-3 text-slate-700 hover:bg-slate-50"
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
            <h3 className="type-overline px-2 text-slate-500">
              Sent Requests ({inbox.outgoingRequests.length})
            </h3>
            {inbox.outgoingRequests.length === 0 ? (
              <div className="type-caption rounded-2xl border border-black/[0.06] bg-white p-4 text-center text-slate-500">
                No pending outgoing requests.
              </div>
            ) : (
              <div className="divide-y divide-slate-200/70 overflow-hidden rounded-2xl border border-black/[0.06] bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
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
                        <span className="type-item truncate text-slate-900">
                          {req.followee.displayName}
                        </span>
                        {req.followee.visibility === 'private' && (
                          <Lock className="h-3 w-3 shrink-0 text-slate-400" />
                        )}
                        {req.followee.followsViewer && (
                          <span
                            data-testid={`social-follows-you-${req.followee.handle}`}
                            className="type-badge shrink-0 rounded-full bg-slate-100 px-2 py-0.5 text-slate-600"
                          >
                            Follows you
                          </span>
                        )}
                      </div>
                      <p className="type-caption truncate text-slate-500">
                        @{req.followee.handle}
                      </p>
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        void socialService.unfollowUser(req.followee.handle)
                      }
                      data-testid={`social-cancel-request-${req.followee.handle}`}
                      className="type-control-sm flex min-h-[36px] shrink-0 items-center gap-1 rounded-xl border border-slate-300 bg-white px-3 text-slate-700 hover:bg-slate-50"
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
            <h3 className="type-overline px-2 text-slate-500">
              Followers ({inbox.followers.length})
            </h3>
            {inbox.followers.length === 0 ? (
              <div className="type-caption rounded-2xl border border-black/[0.06] bg-white p-4 text-center text-slate-500">
                No followers yet.
              </div>
            ) : (
              <div className="divide-y divide-slate-200/70 overflow-hidden rounded-2xl border border-black/[0.06] bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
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
                      <p className="type-item truncate text-slate-900">
                        {follower.displayName}
                      </p>
                      <p className="type-caption truncate text-slate-500">
                        @{follower.handle}
                      </p>
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        void socialService.removeFollower(follower.id)
                      }
                      data-testid={`social-remove-follower-${follower.handle}`}
                      className="type-control-sm flex min-h-[36px] items-center gap-1 rounded-xl border border-slate-300 bg-white px-3 text-slate-700 hover:bg-slate-50"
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
    </div>
  );
};
