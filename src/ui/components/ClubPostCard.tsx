import React, { useMemo, useState } from 'react';
import {
  BookOpen,
  CornerDownRight,
  Eye,
  EyeOff,
  Heart,
  MessageCircle,
  Pencil,
  Send,
  ShieldAlert,
  SmilePlus,
  Trash2,
  X,
} from 'lucide-react';
import {
  buildClubReplyThreads,
  CLUB_POST_MAX_LENGTH,
  CLUB_REPLY_MAX_LENGTH,
  type BookClubPost,
  type BookClubPostReply,
  type ClubPostReactionResult,
  type ClubReplyLikeResult,
  type ReactionKind,
  type UpdateClubPostInput,
} from '../../domain/bookClubs';
import {
  REACTION_KINDS,
  REACTION_META,
  type PostReactionSummary,
} from '../../domain/posts';
import { ThemeCheckbox } from './ThemeCheckbox';

interface ClubPostCardProps {
  readonly post: BookClubPost;
  readonly viewerUserId: string | null;
  readonly isClubOwner: boolean;
  readonly canParticipate: boolean;
  readonly onOpenProfile?: (handle: string) => void;
  readonly onRequireAuth?: () => void;
  readonly onUpdatePost: (
    postId: string,
    input: UpdateClubPostInput,
  ) => Promise<void>;
  readonly onDeletePost: (postId: string) => Promise<void>;
  readonly onTogglePostReaction?: (
    postId: string,
    reaction: ReactionKind,
    currentlyReacted: boolean,
  ) => Promise<ClubPostReactionResult>;
  readonly onLoadReplies: (
    postId: string,
  ) => Promise<readonly BookClubPostReply[]>;
  readonly onCreateReply: (
    postId: string,
    body: string,
    parentReplyId?: string | null,
  ) => Promise<BookClubPostReply>;
  readonly onDeleteReply: (postId: string, replyId: string) => Promise<void>;
  readonly onToggleReplyLike?: (
    replyId: string,
    currentlyLiked: boolean,
  ) => Promise<ClubReplyLikeResult>;
}

function formatRelativeTime(iso: string): string {
  const ts = Date.parse(iso);
  if (Number.isNaN(ts)) return iso;
  const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (diffSec < 60) return 'just now';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const diffDays = Math.floor(diffHr / 24);
  if (diffDays < 7) return `${diffDays}d ago`;
  return new Intl.DateTimeFormat(undefined, {
    month: 'short',
    day: 'numeric',
  }).format(new Date(ts));
}

function applyOptimisticReaction(
  reactions: readonly PostReactionSummary[],
  kind: ReactionKind,
  currentlyReacted: boolean,
): PostReactionSummary[] {
  const existing = reactions.find((r) => r.reaction === kind);
  if (currentlyReacted) {
    if (!existing) return [...reactions];
    const nextCount = Math.max(0, existing.count - 1);
    if (nextCount === 0) {
      return reactions.filter((r) => r.reaction !== kind);
    }
    return reactions.map((r) =>
      r.reaction === kind
        ? { ...r, count: nextCount, viewerReacted: false }
        : r,
    );
  }
  if (existing) {
    return reactions.map((r) =>
      r.reaction === kind
        ? { ...r, count: r.count + 1, viewerReacted: true }
        : r,
    );
  }
  return [...reactions, { reaction: kind, count: 1, viewerReacted: true }];
}

export const ClubPostCard: React.FC<ClubPostCardProps> = ({
  post,
  viewerUserId,
  isClubOwner,
  canParticipate,
  onOpenProfile,
  onRequireAuth,
  onUpdatePost,
  onDeletePost,
  onTogglePostReaction,
  onLoadReplies,
  onCreateReply,
  onDeleteReply,
  onToggleReplyLike,
}) => {
  const isAuthor = viewerUserId !== null && post.author.id === viewerUserId;
  const canDelete = isAuthor || isClubOwner;

  const [spoilerRevealed, setSpoilerRevealed] = useState(false);
  const [isEditing, setIsEditing] = useState(false);
  const [editBody, setEditBody] = useState(post.body);
  const [editSpoilers, setEditSpoilers] = useState(post.containsSpoilers);
  const [isBusy, setIsBusy] = useState(false);

  const [optimisticReactions, setOptimisticReactions] = useState<
    readonly PostReactionSummary[] | null
  >(null);
  const [pendingReactions, setPendingReactions] = useState<Set<ReactionKind>>(
    () => new Set(),
  );
  const [pickerOpen, setPickerOpen] = useState(false);

  const [repliesOpen, setRepliesOpen] = useState(false);
  const [repliesLoaded, setRepliesLoaded] = useState(false);
  const [isLoadingReplies, setIsLoadingReplies] = useState(false);
  const [replies, setReplies] = useState<readonly BookClubPostReply[]>([]);
  const [pendingReplyLikes, setPendingReplyLikes] = useState<Set<string>>(
    () => new Set(),
  );
  const [replyBody, setReplyBody] = useState('');
  const [replyTarget, setReplyTarget] = useState<BookClubPostReply | null>(
    null,
  );

  const effectiveReactions = optimisticReactions ?? post.reactions;
  const heartSummary = effectiveReactions.find((r) => r.reaction === 'heart');
  const otherReactions = effectiveReactions.filter(
    (r) => r.reaction !== 'heart' && r.count > 0,
  );

  const threads = useMemo(() => buildClubReplyThreads(replies), [replies]);

  const handleReactionClick = async (kind: ReactionKind) => {
    if (!viewerUserId) {
      onRequireAuth?.();
      return;
    }
    if (!onTogglePostReaction || pendingReactions.has(kind)) return;

    const current = effectiveReactions.find((r) => r.reaction === kind);
    const currentlyReacted = Boolean(current?.viewerReacted);
    const previousOptimistic = optimisticReactions;
    setOptimisticReactions(
      applyOptimisticReaction(effectiveReactions, kind, currentlyReacted),
    );
    setPickerOpen(false);
    setPendingReactions((prev) => new Set(prev).add(kind));

    try {
      const res = await onTogglePostReaction(post.id, kind, currentlyReacted);
      setOptimisticReactions(res.reactions);
    } catch {
      setOptimisticReactions(previousOptimistic);
    } finally {
      setPendingReactions((prev) => {
        const next = new Set(prev);
        next.delete(kind);
        return next;
      });
    }
  };

  const handleToggleReplies = async () => {
    const nextOpen = !repliesOpen;
    setRepliesOpen(nextOpen);
    if (nextOpen && !repliesLoaded) {
      setIsLoadingReplies(true);
      try {
        const loaded = await onLoadReplies(post.id);
        setReplies(loaded);
        setRepliesLoaded(true);
      } finally {
        setIsLoadingReplies(false);
      }
    }
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editBody.trim() || isBusy) return;
    setIsBusy(true);
    try {
      await onUpdatePost(post.id, {
        body: editBody.trim(),
        containsSpoilers: editSpoilers,
      });
      setIsEditing(false);
    } finally {
      setIsBusy(false);
    }
  };

  const handleDeletePost = async () => {
    if (isBusy) return;
    setIsBusy(true);
    try {
      await onDeletePost(post.id);
    } finally {
      setIsBusy(false);
    }
  };

  const handleSubmitReply = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = replyBody.trim();
    if (!trimmed || isBusy) return;
    setIsBusy(true);
    try {
      const created = await onCreateReply(
        post.id,
        trimmed,
        replyTarget?.id ?? null,
      );
      setReplies((prev) => [...prev, created]);
      setRepliesLoaded(true);
      setReplyBody('');
      setReplyTarget(null);
    } finally {
      setIsBusy(false);
    }
  };

  const handleDeleteReply = async (replyId: string) => {
    if (isBusy) return;
    setIsBusy(true);
    try {
      await onDeleteReply(post.id, replyId);
      setReplies((prev) => prev.filter((r) => r.id !== replyId));
    } finally {
      setIsBusy(false);
    }
  };

  const handleToggleReplyLike = async (reply: BookClubPostReply) => {
    if (!viewerUserId) {
      onRequireAuth?.();
      return;
    }
    if (!onToggleReplyLike || pendingReplyLikes.has(reply.id)) return;

    const previousReplies = replies;
    const nextLiked = !reply.viewerLiked;
    const nextCount = nextLiked
      ? reply.likeCount + 1
      : Math.max(0, reply.likeCount - 1);

    setReplies((prev) =>
      prev.map((r) =>
        r.id === reply.id
          ? { ...r, viewerLiked: nextLiked, likeCount: nextCount }
          : r,
      ),
    );
    setPendingReplyLikes((prev) => new Set(prev).add(reply.id));

    try {
      const res = await onToggleReplyLike(reply.id, reply.viewerLiked);
      setReplies((prev) =>
        prev.map((r) =>
          r.id === reply.id
            ? { ...r, viewerLiked: res.viewerLiked, likeCount: res.likeCount }
            : r,
        ),
      );
    } catch {
      setReplies(previousReplies);
    } finally {
      setPendingReplyLikes((prev) => {
        const next = new Set(prev);
        next.delete(reply.id);
        return next;
      });
    }
  };

  const renderReplyRow = (
    reply: BookClubPostReply,
    replyTo: { authorHandle: string; snippet: string } | null,
    isNested: boolean,
  ) => {
    const canDeleteThisReply =
      viewerUserId !== null &&
      (reply.author.id === viewerUserId || isClubOwner);

    return (
      <div
        key={reply.id}
        data-testid={`club-reply-${reply.id}`}
        className={`space-y-1 rounded-[var(--theme-radius-card)] border border-[var(--theme-border-subtle)] bg-[var(--theme-bg-panel-muted)] p-2.5 ${
          isNested ? 'ml-4' : ''
        }`}
      >
        {replyTo && (
          <p
            data-testid={`club-reply-target-${reply.id}`}
            className="type-caption flex items-center gap-1 truncate text-[var(--theme-text-muted)]"
          >
            <CornerDownRight className="h-3 w-3 shrink-0" />
            Replying to @{replyTo.authorHandle}: {replyTo.snippet}
          </p>
        )}
        <div className="flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => onOpenProfile?.(reply.author.handle)}
            className="type-caption font-medium text-[var(--theme-text-primary)]"
          >
            {reply.author.displayName}{' '}
            <span className="text-[var(--theme-text-secondary)]">
              @{reply.author.handle}
            </span>
          </button>
          <span className="type-badge text-[var(--theme-text-muted)]">
            {formatRelativeTime(reply.createdAt)}
          </span>
        </div>
        <p className="type-caption text-[var(--theme-text-secondary)]">
          {reply.body}
        </p>
        <div className="flex items-center gap-3 pt-0.5">
          {onToggleReplyLike && (
            <button
              type="button"
              disabled={pendingReplyLikes.has(reply.id)}
              onClick={() => void handleToggleReplyLike(reply)}
              data-testid={`club-reply-like-${reply.id}`}
              aria-pressed={reply.viewerLiked}
              className={`type-badge inline-flex items-center gap-1 transition-colors disabled:opacity-50 ${
                reply.viewerLiked
                  ? 'text-[var(--theme-accent-primary)]'
                  : 'text-[var(--theme-text-secondary)] hover:text-[var(--theme-accent-primary)]'
              }`}
            >
              <Heart
                className={`h-3 w-3 ${reply.viewerLiked ? 'fill-current' : ''}`}
              />
              {reply.likeCount > 0 ? (
                <span className="tabular-nums">{reply.likeCount}</span>
              ) : (
                <span>Like</span>
              )}
            </button>
          )}
          {canParticipate && (
            <button
              type="button"
              onClick={() => setReplyTarget(reply)}
              data-testid={`club-reply-to-button-${reply.id}`}
              className="type-badge text-[var(--theme-accent-primary)] hover:underline"
            >
              Reply
            </button>
          )}
          {canDeleteThisReply && (
            <button
              type="button"
              disabled={isBusy}
              onClick={() => void handleDeleteReply(reply.id)}
              data-testid={`club-reply-delete-${reply.id}`}
              className="type-badge text-[var(--theme-danger)] hover:underline"
            >
              Delete
            </button>
          )}
        </div>
      </div>
    );
  };

  return (
    <article
      className="theme-panel space-y-3 p-4"
      data-testid={`club-post-card-${post.id}`}
    >
      <div className="flex items-start justify-between gap-2">
        <button
          type="button"
          onClick={() => onOpenProfile?.(post.author.handle)}
          className="min-w-0 text-left"
        >
          <span className="type-item text-[var(--theme-text-primary)]">
            {post.author.displayName}
          </span>{' '}
          <span className="type-caption font-medium text-[var(--theme-text-secondary)]">
            @{post.author.handle}
          </span>
        </button>

        <div className="flex shrink-0 items-center gap-1.5">
          <span className="type-badge text-[var(--theme-text-muted)]">
            {formatRelativeTime(post.createdAt)}
          </span>
          {isAuthor && !isEditing && (
            <button
              type="button"
              disabled={isBusy}
              onClick={() => {
                setEditBody(post.body);
                setEditSpoilers(post.containsSpoilers);
                setIsEditing(true);
              }}
              aria-label="Edit post"
              data-testid={`club-post-edit-${post.id}`}
              className="flex min-h-[32px] min-w-[32px] items-center justify-center rounded-[var(--theme-radius-button)] text-[var(--theme-text-muted)] hover:text-[var(--theme-text-primary)]"
            >
              <Pencil className="h-3.5 w-3.5" />
            </button>
          )}
          {canDelete && !isEditing && (
            <button
              type="button"
              disabled={isBusy}
              onClick={() => void handleDeletePost()}
              aria-label="Delete post"
              data-testid={`club-post-delete-${post.id}`}
              className="flex min-h-[32px] min-w-[32px] items-center justify-center rounded-[var(--theme-radius-button)] text-[var(--theme-danger)] hover:bg-[var(--theme-danger)]/15"
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      </div>

      {post.read && (
        <div className="flex items-center">
          <span
            data-testid={`club-post-read-tag-${post.id}`}
            className="type-badge inline-flex items-center gap-1 rounded-[var(--theme-radius-pill)] border border-[var(--theme-accent-primary)]/40 bg-[var(--theme-accent-primary)]/15 px-2.5 py-0.5 text-[var(--theme-accent-primary)]"
          >
            <BookOpen className="h-3 w-3" />
            {post.read.title}
          </span>
        </div>
      )}

      {isEditing ? (
        <form onSubmit={handleSaveEdit} className="space-y-2">
          <textarea
            rows={3}
            maxLength={CLUB_POST_MAX_LENGTH}
            value={editBody}
            onChange={(e) => setEditBody(e.target.value)}
            data-testid={`club-post-edit-input-${post.id}`}
            className="theme-input type-body w-full px-3 py-2"
          />
          <div className="flex items-center justify-between gap-2">
            <ThemeCheckbox
              checked={editSpoilers}
              onChange={setEditSpoilers}
              label="Contains spoilers"
              testId={`club-post-edit-spoiler-checkbox-${post.id}`}
            />
            <div className="flex gap-1.5">
              <button
                type="button"
                disabled={isBusy}
                onClick={() => setIsEditing(false)}
                className="theme-button-secondary type-control-sm min-h-[34px] px-3"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={isBusy}
                data-testid={`club-post-edit-save-${post.id}`}
                className="theme-button-primary type-control-sm min-h-[34px] px-3"
              >
                Save
              </button>
            </div>
          </div>
        </form>
      ) : post.containsSpoilers && !spoilerRevealed ? (
        <button
          type="button"
          onClick={() => setSpoilerRevealed(true)}
          data-testid={`club-post-spoiler-veil-${post.id}`}
          className="flex w-full items-center justify-between gap-2 rounded-[var(--theme-radius-card)] border border-[var(--theme-border-strong)] bg-[var(--theme-bg-panel-muted)] px-3 py-3 text-left"
        >
          <span className="type-caption flex items-center gap-2 text-[var(--theme-text-secondary)]">
            <ShieldAlert className="h-4 w-4 text-[var(--theme-accent-primary)]" />
            Contains spoilers — tap to reveal
          </span>
          <Eye className="h-4 w-4 text-[var(--theme-text-muted)]" />
        </button>
      ) : (
        <div className="space-y-2">
          {post.containsSpoilers && spoilerRevealed && (
            <div className="flex items-center justify-between gap-2 rounded-[var(--theme-radius-button)] border border-[var(--theme-border-subtle)] bg-[var(--theme-bg-panel-muted)] px-2.5 py-1">
              <span className="type-badge inline-flex items-center gap-1 text-[var(--theme-accent-primary)]">
                <ShieldAlert className="h-3 w-3" />
                Spoiler
              </span>
              <button
                type="button"
                onClick={() => setSpoilerRevealed(false)}
                data-testid={`club-post-hide-spoiler-${post.id}`}
                className="type-badge inline-flex items-center gap-1 text-[var(--theme-text-secondary)] hover:text-[var(--theme-text-primary)]"
              >
                <EyeOff className="h-3 w-3" />
                Hide spoiler
              </button>
            </div>
          )}
          <p
            data-testid={`club-post-body-${post.id}`}
            className="type-body whitespace-pre-wrap text-[var(--theme-text-primary)]"
          >
            {post.body}
          </p>
        </div>
      )}

      {!isEditing && (
        <div className="flex flex-wrap items-center gap-1.5 border-t border-[var(--theme-border-subtle)] pt-2">
          <button
            type="button"
            disabled={pendingReactions.has('heart')}
            onClick={() => void handleReactionClick('heart')}
            data-testid={`club-post-heart-${post.id}`}
            aria-pressed={heartSummary?.viewerReacted ?? false}
            className={`type-control-sm inline-flex min-h-[32px] items-center gap-1 rounded-[var(--theme-radius-pill)] border px-2.5 transition-colors disabled:opacity-50 ${
              heartSummary?.viewerReacted
                ? 'border-[var(--theme-accent-primary)] bg-[var(--theme-accent-primary)]/15 text-[var(--theme-accent-primary)]'
                : 'border-[var(--theme-border-subtle)] bg-[var(--theme-bg-elevated)] text-[var(--theme-text-secondary)] hover:text-[var(--theme-text-primary)]'
            }`}
          >
            <Heart
              className={`h-3.5 w-3.5 ${heartSummary?.viewerReacted ? 'fill-current' : ''}`}
            />
            {heartSummary && heartSummary.count > 0 && (
              <span className="tabular-nums">{heartSummary.count}</span>
            )}
          </button>

          {otherReactions.map((item) => (
            <button
              key={item.reaction}
              type="button"
              disabled={pendingReactions.has(item.reaction)}
              onClick={() => void handleReactionClick(item.reaction)}
              data-testid={`club-post-reaction-pill-${post.id}-${item.reaction}`}
              aria-pressed={item.viewerReacted}
              aria-label={`${REACTION_META[item.reaction].label} (${item.count})`}
              className={`type-control-sm inline-flex min-h-[32px] items-center gap-1 rounded-[var(--theme-radius-pill)] border px-2.5 transition-colors disabled:opacity-50 ${
                item.viewerReacted
                  ? 'border-[var(--theme-accent-primary)] bg-[var(--theme-accent-primary)]/15 text-[var(--theme-accent-primary)]'
                  : 'border-[var(--theme-border-subtle)] bg-[var(--theme-bg-elevated)] text-[var(--theme-text-secondary)] hover:text-[var(--theme-text-primary)]'
              }`}
            >
              <span>{REACTION_META[item.reaction].emoji}</span>
              <span className="tabular-nums">{item.count}</span>
            </button>
          ))}

          {onTogglePostReaction && (
            <button
              type="button"
              onClick={() => {
                if (!viewerUserId) {
                  onRequireAuth?.();
                  return;
                }
                setPickerOpen((prev) => !prev);
              }}
              data-testid={`club-post-reaction-picker-toggle-${post.id}`}
              aria-label="Add reaction"
              aria-expanded={pickerOpen}
              className="type-control-sm inline-flex min-h-[32px] items-center justify-center rounded-[var(--theme-radius-pill)] border border-[var(--theme-border-subtle)] bg-[var(--theme-bg-elevated)] px-2 text-[var(--theme-text-secondary)] hover:text-[var(--theme-text-primary)]"
            >
              <SmilePlus className="h-3.5 w-3.5" />
            </button>
          )}

          <button
            type="button"
            onClick={() => void handleToggleReplies()}
            data-testid={`club-post-replies-toggle-${post.id}`}
            aria-expanded={repliesOpen}
            className={`type-control-sm inline-flex min-h-[32px] items-center gap-1 rounded-[var(--theme-radius-pill)] border px-2.5 transition-colors ${
              repliesOpen
                ? 'border-[var(--theme-accent-primary)] bg-[var(--theme-accent-primary)]/15 text-[var(--theme-accent-primary)]'
                : 'border-[var(--theme-border-subtle)] bg-[var(--theme-bg-elevated)] text-[var(--theme-text-secondary)] hover:text-[var(--theme-text-primary)]'
            }`}
          >
            <MessageCircle className="h-3.5 w-3.5" />
            <span className="tabular-nums">
              {post.replyCount}{' '}
              {post.replyCount === 1 ? 'reply' : 'replies'}
            </span>
          </button>
        </div>
      )}

      {pickerOpen && !isEditing && (
        <div
          data-testid={`club-post-reaction-picker-${post.id}`}
          className="flex flex-wrap items-center gap-1.5 rounded-[var(--theme-radius-card)] border border-[var(--theme-border-subtle)] bg-[var(--theme-bg-panel-muted)] p-1.5"
        >
          {REACTION_KINDS.map((kind) => {
            const active = effectiveReactions.some(
              (r) => r.reaction === kind && r.viewerReacted,
            );
            return (
              <button
                key={kind}
                type="button"
                disabled={pendingReactions.has(kind)}
                onClick={() => void handleReactionClick(kind)}
                data-testid={`club-post-reaction-option-${post.id}-${kind}`}
                aria-label={REACTION_META[kind].label}
                className={`type-control-sm inline-flex min-h-[32px] items-center gap-1 rounded-[var(--theme-radius-pill)] border px-2.5 transition-colors ${
                  active
                    ? 'border-[var(--theme-accent-primary)] bg-[var(--theme-accent-primary)]/15 text-[var(--theme-accent-primary)]'
                    : 'border-transparent hover:bg-[var(--theme-bg-elevated)]'
                }`}
              >
                <span>{REACTION_META[kind].emoji}</span>
              </button>
            );
          })}
        </div>
      )}

      {repliesOpen && (
        <div
          data-testid={`club-post-replies-panel-${post.id}`}
          className="space-y-2 border-t border-[var(--theme-border-subtle)] pt-2"
        >
          {isLoadingReplies ? (
            <p className="type-caption text-[var(--theme-text-muted)]">
              Loading replies…
            </p>
          ) : threads.length === 0 ? (
            <p className="type-caption text-[var(--theme-text-muted)]">
              No replies yet.
            </p>
          ) : (
            <div className="space-y-2">
              {threads.map((thread) => (
                <div key={thread.root.id} className="space-y-1.5">
                  {renderReplyRow(thread.root, null, false)}
                  {thread.children.map((child) =>
                    renderReplyRow(child.reply, child.replyTo, true),
                  )}
                </div>
              ))}
            </div>
          )}

          {canParticipate && (
            <form onSubmit={handleSubmitReply} className="space-y-1.5 pt-1">
              {replyTarget && (
                <div className="flex items-center justify-between gap-2 rounded-[var(--theme-radius-button)] bg-[var(--theme-bg-panel-muted)] px-2.5 py-1">
                  <span className="type-badge truncate text-[var(--theme-text-secondary)]">
                    Replying to @{replyTarget.author.handle}
                  </span>
                  <button
                    type="button"
                    onClick={() => setReplyTarget(null)}
                    aria-label="Cancel reply target"
                    className="text-[var(--theme-text-muted)] hover:text-[var(--theme-text-primary)]"
                  >
                    <X className="h-3 w-3" />
                  </button>
                </div>
              )}
              <div className="flex gap-2">
                <input
                  type="text"
                  maxLength={CLUB_REPLY_MAX_LENGTH}
                  value={replyBody}
                  onChange={(e) => setReplyBody(e.target.value)}
                  placeholder={
                    replyTarget
                      ? `Reply to @${replyTarget.author.handle}...`
                      : 'Write a reply...'
                  }
                  data-testid={`club-reply-input-${post.id}`}
                  className="theme-input type-caption flex-1 px-3 py-2"
                />
                <button
                  type="submit"
                  disabled={isBusy || !replyBody.trim()}
                  data-testid={`club-reply-submit-${post.id}`}
                  aria-label="Send reply"
                  className="theme-button-primary flex min-h-[38px] min-w-[38px] items-center justify-center px-3 disabled:opacity-40"
                >
                  <Send className="h-3.5 w-3.5" />
                </button>
              </div>
            </form>
          )}
        </div>
      )}
    </article>
  );
};
