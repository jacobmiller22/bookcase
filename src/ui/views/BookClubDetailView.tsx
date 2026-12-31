import React, { useCallback, useEffect, useState } from 'react';
import {
  ArrowLeft,
  BookOpen,
  Calendar,
  ChevronDown,
  ChevronUp,
  Globe,
  History,
  Lock,
  Send,
  Settings,
  Users,
} from 'lucide-react';
import {
  useAuth,
  useBookClubsService,
} from '../../composition/AppContext';
import {
  CLUB_POST_MAX_LENGTH,
  type BookClubDetail,
  type BookClubPost,
  type BookClubRead,
  type UpdateClubPostInput,
} from '../../domain/bookClubs';
import { BookCover } from '../components/BookCover';
import { ClubPostCard } from '../components/ClubPostCard';
import { ClubSettingsSheet } from '../components/ClubSettingsSheet';
import { SetActiveBookSheet } from '../components/SetActiveBookSheet';
import { ThemeCheckbox } from '../components/ThemeCheckbox';

interface BookClubDetailViewProps {
  readonly slug: string;
  readonly onBack: () => void;
  readonly onOpenProfile?: (handle: string) => void;
  readonly onOpenSettings?: () => void;
  readonly onShowToast?: (message: string) => void;
}

export const BookClubDetailView: React.FC<BookClubDetailViewProps> = ({
  slug,
  onBack,
  onOpenProfile,
  onOpenSettings,
  onShowToast,
}) => {
  const auth = useAuth();
  const bookClubsService = useBookClubsService();

  const [club, setClub] = useState<BookClubDetail | null>(null);
  const [isLoadingClub, setIsLoadingClub] = useState(true);
  const [clubError, setClubError] = useState<string | null>(null);

  const [posts, setPosts] = useState<readonly BookClubPost[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [isLoadingPosts, setIsLoadingPosts] = useState(false);
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const [filterMode, setFilterMode] = useState<'all' | 'active-book'>('all');

  const [postBody, setPostBody] = useState('');
  const [containsSpoilers, setContainsSpoilers] = useState(false);
  const [tagActiveBook, setTagActiveBook] = useState(true);
  const [isPosting, setIsPosting] = useState(false);

  const [pastReadsOpen, setPastReadsOpen] = useState(false);
  const [pastReads, setPastReads] = useState<readonly BookClubRead[]>([]);
  const [setBookOpen, setSetBookOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [isMembershipBusy, setIsMembershipBusy] = useState(false);

  const viewerUserId =
    auth.status === 'signed_in' && !auth.needsOnboarding ? auth.user.id : null;

  const loadClubAndPosts = useCallback(
    async (signal?: AbortSignal) => {
      setIsLoadingClub(true);
      setClubError(null);
      try {
        const detail = await bookClubsService.getClub(slug, signal);
        if (signal?.aborted) return;
        setClub(detail);
        setIsLoadingPosts(true);
        const readId =
          filterMode === 'active-book' && detail.activeRead
            ? detail.activeRead.id
            : null;
        const page = await bookClubsService.listPosts(
          detail.slug,
          { readId, limit: 20 },
          signal,
        );
        if (signal?.aborted) return;
        setPosts(page.posts);
        setNextCursor(page.nextCursor);
      } catch (err) {
        if (!signal?.aborted) {
          setClubError(
            err instanceof Error ? err.message : 'Unable to load book club.',
          );
        }
      } finally {
        if (!signal?.aborted) {
          setIsLoadingClub(false);
          setIsLoadingPosts(false);
        }
      }
    },
    [bookClubsService, slug, filterMode],
  );

  useEffect(() => {
    const controller = new AbortController();
    void loadClubAndPosts(controller.signal);
    return () => controller.abort();
  }, [loadClubAndPosts]);

  const handleLoadMorePosts = async () => {
    if (!club || !nextCursor || isLoadingMore) return;
    setIsLoadingMore(true);
    try {
      const readId =
        filterMode === 'active-book' && club.activeRead
          ? club.activeRead.id
          : null;
      const page = await bookClubsService.listPosts(club.slug, {
        readId,
        cursor: nextCursor,
        limit: 20,
      });
      const seen = new Set(posts.map((p) => p.id));
      setPosts((prev) => [
        ...prev,
        ...page.posts.filter((p) => !seen.has(p.id)),
      ]);
      setNextCursor(page.nextCursor);
    } finally {
      setIsLoadingMore(false);
    }
  };

  const handleJoin = async () => {
    if (!club) return;
    if (!viewerUserId) {
      onOpenSettings?.();
      return;
    }
    setIsMembershipBusy(true);
    try {
      const updated = await bookClubsService.joinPublicClub(club.slug);
      setClub(updated);
      onShowToast?.(`Joined ${updated.name}`);
    } finally {
      setIsMembershipBusy(false);
    }
  };

  const handleLeave = async () => {
    if (!club) return;
    setIsMembershipBusy(true);
    try {
      await bookClubsService.leaveClub(club.slug);
      setClub({
        ...club,
        viewerRole: null,
        memberCount: Math.max(0, club.memberCount - 1),
      });
      onShowToast?.(`Left ${club.name}`);
    } finally {
      setIsMembershipBusy(false);
    }
  };

  const handleTogglePastReads = async () => {
    if (!club) return;
    const next = !pastReadsOpen;
    setPastReadsOpen(next);
    if (next) {
      const reads = await bookClubsService.listReads(club.slug);
      setPastReads(reads.filter((r) => r.status !== 'active'));
    }
  };

  const handleCreatePost = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!club || !postBody.trim() || isPosting) return;
    setIsPosting(true);
    try {
      const created = await bookClubsService.createPost(club.slug, {
        body: postBody.trim(),
        containsSpoilers,
        readId:
          club.activeRead && tagActiveBook ? club.activeRead.id : null,
      });
      setPosts((prev) => [created, ...prev]);
      setPostBody('');
      setContainsSpoilers(false);
    } finally {
      setIsPosting(false);
    }
  };

  const handleUpdatePost = async (
    postId: string,
    input: UpdateClubPostInput,
  ) => {
    if (!club) return;
    const updated = await bookClubsService.updatePost(club.slug, postId, input);
    setPosts((prev) => prev.map((p) => (p.id === postId ? updated : p)));
  };

  const handleDeletePost = async (postId: string) => {
    if (!club) return;
    await bookClubsService.deletePost(club.slug, postId);
    setPosts((prev) => prev.filter((p) => p.id !== postId));
  };

  if (isLoadingClub && !club) {
    return (
      <div
        className="flex min-h-full flex-col bg-[var(--theme-bg-canvas)] px-4 py-6"
        data-testid="book-club-detail-loading"
      >
        <p className="type-body text-center text-[var(--theme-text-secondary)]">
          Loading book club…
        </p>
      </div>
    );
  }

  if (clubError || !club) {
    return (
      <div
        className="flex min-h-full flex-col gap-4 bg-[var(--theme-bg-canvas)] px-4 py-6"
        data-testid="book-club-detail-error"
      >
        <button
          type="button"
          onClick={onBack}
          className="type-control-sm flex items-center gap-1.5 text-[var(--theme-accent-primary)]"
        >
          <ArrowLeft className="h-4 w-4" />
          Back to Book Clubs
        </button>
        <div className="theme-panel p-5 text-center">
          <p className="type-body text-[var(--theme-text-secondary)]">
            {clubError ?? 'Book club not found.'}
          </p>
        </div>
      </div>
    );
  }

  const isOwner = club.viewerRole === 'owner';
  const isMember = club.viewerRole !== null;

  return (
    <div
      className="flex min-h-full flex-col space-y-4 bg-[var(--theme-bg-canvas)] px-4 py-4 text-[var(--theme-text-primary)]"
      data-testid="book-club-detail-view"
    >
      <div className="flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={onBack}
          data-testid="club-detail-back"
          className="type-control-sm flex min-h-[36px] items-center gap-1.5 text-[var(--theme-accent-primary)]"
        >
          <ArrowLeft className="h-4 w-4" />
          Book Clubs
        </button>

        <div className="flex items-center gap-2">
          {isOwner && (
            <button
              type="button"
              onClick={() => setSettingsOpen(true)}
              data-testid="club-detail-settings-button"
              className="theme-button-secondary type-control-sm flex min-h-[36px] items-center gap-1.5 px-3"
            >
              <Settings className="h-3.5 w-3.5" />
              Settings
            </button>
          )}
          {!isOwner && isMember && (
            <button
              type="button"
              disabled={isMembershipBusy}
              onClick={() => void handleLeave()}
              data-testid="club-detail-leave-button"
              className="theme-button-secondary type-control-sm min-h-[36px] px-3"
            >
              Leave Club
            </button>
          )}
          {!isMember && club.visibility === 'public' && (
            <button
              type="button"
              disabled={isMembershipBusy}
              onClick={() => void handleJoin()}
              data-testid="club-detail-join-button"
              className="theme-button-primary type-control-sm min-h-[36px] px-3"
            >
              Join Club
            </button>
          )}
        </div>
      </div>

      <section className="theme-panel space-y-2 p-4">
        <div className="flex items-center gap-2">
          <h2
            className="type-title text-[var(--theme-text-primary)]"
            data-testid="club-detail-name"
          >
            {club.name}
          </h2>
          <span className="type-badge inline-flex items-center gap-1 rounded-[var(--theme-radius-pill)] border border-[var(--theme-border-subtle)] bg-[var(--theme-bg-elevated)] px-2 py-0.5 text-[var(--theme-text-secondary)]">
            {club.visibility === 'private' ? (
              <>
                <Lock className="h-3 w-3" /> Private
              </>
            ) : (
              <>
                <Globe className="h-3 w-3" /> Public
              </>
            )}
          </span>
        </div>
        {club.description && (
          <p className="type-body text-[var(--theme-text-secondary)]">
            {club.description}
          </p>
        )}
        <p className="type-caption flex items-center gap-1.5 text-[var(--theme-text-muted)]">
          <Users className="h-3.5 w-3.5" />
          {club.memberCount} {club.memberCount === 1 ? 'member' : 'members'} ·
          Hosted by @{club.owner.handle}
        </p>
      </section>

      <section
        className="theme-panel space-y-3 p-4"
        data-testid="club-active-book-banner"
      >
        <div className="flex items-center justify-between gap-2">
          <span className="type-overline text-[var(--theme-text-secondary)]">
            Currently Reading
          </span>
          {isOwner && (
            <button
              type="button"
              onClick={() => setSetBookOpen(true)}
              data-testid="club-set-active-book-button"
              className="type-control-sm text-[var(--theme-accent-primary)] hover:underline"
            >
              {club.activeRead ? 'Change Active Book' : 'Set Active Book'}
            </button>
          )}
        </div>

        {club.activeRead ? (
          <div className="flex items-start gap-3">
            <BookCover
              coverUrl={club.activeRead.coverUrl}
              title={club.activeRead.title}
              size="sm"
            />
            <div className="min-w-0 flex-1 space-y-1">
              <h3
                className="type-item text-[var(--theme-text-primary)]"
                data-testid="club-active-book-title"
              >
                {club.activeRead.title}
              </h3>
              <p className="type-caption truncate text-[var(--theme-text-secondary)]">
                {club.activeRead.authors.join(', ') || 'Unknown author'}
              </p>
              {club.activeRead.pacingNote && (
                <p
                  data-testid="club-active-book-pacing"
                  className="type-caption rounded-[var(--theme-radius-button)] bg-[var(--theme-bg-panel-muted)] px-2.5 py-1 text-[var(--theme-text-secondary)]"
                >
                  {club.activeRead.pacingNote}
                </p>
              )}
              {club.activeRead.targetFinishDate && (
                <p className="type-badge flex items-center gap-1 text-[var(--theme-text-muted)]">
                  <Calendar className="h-3 w-3" />
                  Target: {club.activeRead.targetFinishDate}
                </p>
              )}
            </div>
          </div>
        ) : (
          <div className="flex items-center gap-2 py-1 text-[var(--theme-text-muted)]">
            <BookOpen className="h-4 w-4" />
            <span className="type-caption">
              No active book selected yet.
            </span>
          </div>
        )}

        {club.pastReadCount > 0 && (
          <div className="border-t border-[var(--theme-border-subtle)] pt-2">
            <button
              type="button"
              onClick={() => void handleTogglePastReads()}
              data-testid="club-past-reads-toggle"
              className="type-control-sm flex w-full items-center justify-between text-[var(--theme-text-secondary)]"
            >
              <span className="flex items-center gap-1.5">
                <History className="h-3.5 w-3.5" />
                Past Reads ({club.pastReadCount})
              </span>
              {pastReadsOpen ? (
                <ChevronUp className="h-4 w-4" />
              ) : (
                <ChevronDown className="h-4 w-4" />
              )}
            </button>
            {pastReadsOpen && (
              <div
                className="mt-2 space-y-1.5"
                data-testid="club-past-reads-list"
              >
                {pastReads.map((read) => (
                  <div
                    key={read.id}
                    className="flex items-center justify-between gap-2 rounded-[var(--theme-radius-button)] border border-[var(--theme-border-subtle)] bg-[var(--theme-bg-elevated)] px-3 py-2"
                  >
                    <div className="min-w-0">
                      <p className="type-caption truncate font-medium text-[var(--theme-text-primary)]">
                        {read.title}
                      </p>
                      <p className="type-badge text-[var(--theme-text-muted)]">
                        {read.status}
                      </p>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </section>

      {isMember && (
        <form
          onSubmit={handleCreatePost}
          className="theme-panel space-y-2.5 p-4"
          data-testid="club-post-composer"
        >
          <textarea
            rows={3}
            maxLength={CLUB_POST_MAX_LENGTH}
            value={postBody}
            onChange={(e) => setPostBody(e.target.value)}
            placeholder="Share a thought, reaction, or discussion prompt..."
            data-testid="club-post-composer-input"
            className="theme-input type-body w-full px-3 py-2"
          />
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-3">
              <ThemeCheckbox
                checked={containsSpoilers}
                onChange={setContainsSpoilers}
                label="Spoiler"
                testId="club-post-spoiler-checkbox"
              />
              {club.activeRead && (
                <ThemeCheckbox
                  checked={tagActiveBook}
                  onChange={setTagActiveBook}
                  label="Tag active book"
                  testId="club-post-tag-book-checkbox"
                />
              )}
            </div>
            <button
              type="submit"
              disabled={isPosting || !postBody.trim()}
              data-testid="club-post-composer-submit"
              className="theme-button-primary type-control-sm flex min-h-[38px] items-center gap-1.5 px-4 disabled:opacity-40"
            >
              <Send className="h-3.5 w-3.5" />
              Post
            </button>
          </div>
        </form>
      )}

      {club.activeRead && (
        <div className="flex gap-2">
          <button
            type="button"
            onClick={() => setFilterMode('all')}
            data-testid="club-filter-all"
            className={`type-control-sm min-h-[34px] rounded-[var(--theme-radius-pill)] border px-3 ${
              filterMode === 'all'
                ? 'border-[var(--theme-accent-primary)] bg-[var(--theme-accent-primary)]/15 text-[var(--theme-text-primary)]'
                : 'border-[var(--theme-border-subtle)] bg-[var(--theme-bg-elevated)] text-[var(--theme-text-secondary)]'
            }`}
          >
            All
          </button>
          <button
            type="button"
            onClick={() => setFilterMode('active-book')}
            data-testid="club-filter-active-book"
            className={`type-control-sm min-h-[34px] rounded-[var(--theme-radius-pill)] border px-3 ${
              filterMode === 'active-book'
                ? 'border-[var(--theme-accent-primary)] bg-[var(--theme-accent-primary)]/15 text-[var(--theme-text-primary)]'
                : 'border-[var(--theme-border-subtle)] bg-[var(--theme-bg-elevated)] text-[var(--theme-text-secondary)]'
            }`}
          >
            Active Book
          </button>
        </div>
      )}

      <div className="space-y-3" data-testid="club-discussion-stream">
        {isLoadingPosts ? (
          <p className="type-caption py-4 text-center text-[var(--theme-text-muted)]">
            Loading discussion…
          </p>
        ) : posts.length === 0 ? (
          <div className="theme-panel p-5 text-center">
            <p className="type-body text-[var(--theme-text-secondary)]">
              No discussion posts yet. Start the conversation!
            </p>
          </div>
        ) : (
          posts.map((post) => (
            <ClubPostCard
              key={post.id}
              post={post}
              viewerUserId={viewerUserId}
              isClubOwner={isOwner}
              canParticipate={isMember}
              onOpenProfile={onOpenProfile}
              onRequireAuth={onOpenSettings}
              onUpdatePost={handleUpdatePost}
              onDeletePost={handleDeletePost}
              onTogglePostReaction={async (postId, reaction, currentlyReacted) => {
                const res = currentlyReacted
                  ? await bookClubsService.removePostReaction(
                      club.slug,
                      postId,
                      reaction,
                    )
                  : await bookClubsService.addPostReaction(
                      club.slug,
                      postId,
                      reaction,
                    );
                setPosts((prev) =>
                  prev.map((p) =>
                    p.id === postId ? { ...p, reactions: res.reactions } : p,
                  ),
                );
                return res;
              }}
              onLoadReplies={(postId) =>
                bookClubsService.listReplies(club.slug, postId)
              }
              onCreateReply={async (postId, body, parentReplyId) => {
                const reply = await bookClubsService.createReply(
                  club.slug,
                  postId,
                  { body, parentReplyId },
                );
                setPosts((prev) =>
                  prev.map((p) =>
                    p.id === postId
                      ? { ...p, replyCount: p.replyCount + 1 }
                      : p,
                  ),
                );
                return reply;
              }}
              onDeleteReply={async (postId, replyId) => {
                await bookClubsService.deleteReply(club.slug, postId, replyId);
                setPosts((prev) =>
                  prev.map((p) =>
                    p.id === postId
                      ? { ...p, replyCount: Math.max(0, p.replyCount - 1) }
                      : p,
                  ),
                );
              }}
              onToggleReplyLike={(replyId, currentlyLiked) =>
                currentlyLiked
                  ? bookClubsService.unlikeReply(club.slug, replyId)
                  : bookClubsService.likeReply(club.slug, replyId)
              }
            />
          ))
        )}

        {nextCursor && (
          <button
            type="button"
            disabled={isLoadingMore}
            onClick={() => void handleLoadMorePosts()}
            data-testid="club-posts-load-more"
            className="theme-button-secondary type-control-sm min-h-[40px] w-full"
          >
            {isLoadingMore ? 'Loading…' : 'Load More Posts'}
          </button>
        )}
      </div>

      <SetActiveBookSheet
        isOpen={setBookOpen}
        clubSlug={club.slug}
        currentActiveRead={club.activeRead}
        onClose={() => setSetBookOpen(false)}
        onSaved={(read) => {
          setClub((prev) =>
            prev
              ? {
                  ...prev,
                  activeRead: read,
                  pastReadCount:
                    prev.activeRead && prev.activeRead.id !== read.id
                      ? prev.pastReadCount + 1
                      : prev.pastReadCount,
                }
              : prev,
          );
          onShowToast?.(`Active book set to ${read.title}`);
        }}
      />

      <ClubSettingsSheet
        isOpen={settingsOpen}
        club={club}
        onClose={() => setSettingsOpen(false)}
        onClubUpdated={(updated) => setClub(updated)}
        onClubDeleted={() => {
          onShowToast?.(`Deleted ${club.name}`);
          onBack();
        }}
        onShowToast={onShowToast}
      />
    </div>
  );
};
