import React, { useEffect, useRef, useState } from 'react';
import {
  ChevronRight,
  CornerDownRight,
  Heart,
  Lock,
  MessageCircle,
  MoreHorizontal,
  Pencil,
  Send,
  SmilePlus,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import {
  collectDescendantCommentIds,
  formatActivityHeadline,
  formatPostProgressLabel,
  groupCommentsIntoThreads,
  POST_COMMENT_MAX_LENGTH,
  POST_NOTE_MAX_LENGTH,
  REACTION_KINDS,
  REACTION_META,
  type ActivityPost,
  type CommentLikeMutationResult,
  type CreateCommentInput,
  type CreateCommentResult,
  type DeleteCommentResult,
  type PostComment,
  type PostVisibility,
  type ReactionKind,
  type UpdatePostInput,
} from '../../domain/posts';
import { BookCover } from './BookCover';

interface ActivityPostCardProps {
  readonly post: ActivityPost;
  readonly isAuthor?: boolean;
  readonly viewerUserId?: string | null;
  readonly onOpenProfile?: (handle: string) => void;
  readonly onOpenBook?: (post: ActivityPost) => void;
  readonly onRequireAuth?: () => void;
  readonly onToggleReaction?: (
    postId: string,
    reaction: ReactionKind,
    currentlyReacted: boolean,
  ) => Promise<unknown>;
  readonly onLoadComments?: (postId: string) => Promise<readonly PostComment[]>;
  readonly onAddComment?: (
    postId: string,
    input: CreateCommentInput,
  ) => Promise<CreateCommentResult>;
  readonly onDeleteComment?: (
    postId: string,
    commentId: string,
  ) => Promise<DeleteCommentResult>;
  readonly onToggleCommentLike?: (
    postId: string,
    commentId: string,
    currentlyLiked: boolean,
  ) => Promise<CommentLikeMutationResult>;
  readonly onUpdate?: (postId: string, input: UpdatePostInput) => Promise<unknown>;
  readonly onDelete?: (postId: string) => Promise<unknown>;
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

export const ActivityPostCard: React.FC<ActivityPostCardProps> = ({
  post,
  isAuthor = post.author.relationship === 'self',
  viewerUserId = null,
  onOpenProfile,
  onOpenBook,
  onRequireAuth,
  onToggleReaction,
  onLoadComments,
  onAddComment,
  onDeleteComment,
  onToggleCommentLike,
  onUpdate,
  onDelete,
}) => {
  const [isEditing, setIsEditing] = useState(false);
  const [editNote, setEditNote] = useState(post.note ?? '');
  const [editVisibility, setEditVisibility] = useState<PostVisibility>(
    post.visibility,
  );
  const [isBusy, setIsBusy] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const menuContainerRef = useRef<HTMLDivElement | null>(null);
  const menuButtonRef = useRef<HTMLButtonElement | null>(null);

  const hasMenuActions = Boolean(isAuthor && !isEditing && (onUpdate || onDelete));

  useEffect(() => {
    if (!menuOpen) return;

    const handlePointerDown = (event: PointerEvent) => {
      if (
        menuContainerRef.current &&
        !menuContainerRef.current.contains(event.target as Node)
      ) {
        setMenuOpen(false);
      }
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setMenuOpen(false);
        menuButtonRef.current?.focus();
      }
    };

    document.addEventListener('pointerdown', handlePointerDown);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [menuOpen]);

  const [pickerOpen, setPickerOpen] = useState(false);
  const [pendingReactions, setPendingReactions] = useState<ReadonlySet<ReactionKind>>(
    () => new Set(),
  );

  const [commentsOpen, setCommentsOpen] = useState(false);
  const [commentsLoaded, setCommentsLoaded] = useState(false);
  const [isLoadingComments, setIsLoadingComments] = useState(false);
  const [commentsError, setCommentsError] = useState<string | null>(null);
  const [comments, setComments] = useState<readonly PostComment[]>([]);
  const [commentBody, setCommentBody] = useState('');
  const [replyTarget, setReplyTarget] = useState<{
    readonly commentId: string;
    readonly handle: string;
    readonly snippet: string;
  } | null>(null);
  const [highlightedCommentId, setHighlightedCommentId] = useState<string | null>(
    null,
  );
  const [isSubmittingComment, setIsSubmittingComment] = useState(false);
  const [deletingCommentId, setDeletingCommentId] = useState<string | null>(null);
  const [pendingCommentLikes, setPendingCommentLikes] = useState<
    ReadonlySet<string>
  >(() => new Set());

  const headline = formatActivityHeadline(post);
  const progressInfo = formatPostProgressLabel(post);
  const heartSummary = post.reactions.find((r) => r.reaction === 'heart');
  const otherReactions = post.reactions.filter(
    (r) => r.reaction !== 'heart' && r.count > 0,
  );
  const threads = groupCommentsIntoThreads(comments);

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!onUpdate || isBusy) return;
    setIsBusy(true);
    try {
      await onUpdate(post.id, {
        note: editNote.trim() || null,
        visibility: editVisibility,
      });
      setIsEditing(false);
    } finally {
      setIsBusy(false);
    }
  };

  const handleDelete = async () => {
    if (!onDelete || isBusy) return;
    setIsBusy(true);
    try {
      await onDelete(post.id);
    } finally {
      setIsBusy(false);
    }
  };

  const handleReactionClick = async (reaction: ReactionKind) => {
    if (!viewerUserId) {
      onRequireAuth?.();
      return;
    }
    if (!onToggleReaction || pendingReactions.has(reaction)) return;
    const existing = post.reactions.find((r) => r.reaction === reaction);
    const currentlyReacted = existing?.viewerReacted ?? false;

    setPickerOpen(false);
    setPendingReactions((prev) => new Set(prev).add(reaction));
    try {
      await onToggleReaction(post.id, reaction, currentlyReacted);
    } finally {
      setPendingReactions((prev) => {
        const next = new Set(prev);
        next.delete(reaction);
        return next;
      });
    }
  };

  const handleToggleComments = async () => {
    const nextOpen = !commentsOpen;
    setCommentsOpen(nextOpen);
    if (nextOpen && !commentsLoaded && onLoadComments) {
      setIsLoadingComments(true);
      setCommentsError(null);
      try {
        const loaded = await onLoadComments(post.id);
        setComments(loaded);
        setCommentsLoaded(true);
      } catch (err) {
        setCommentsError(
          err instanceof Error ? err.message : 'Unable to load comments.',
        );
      } finally {
        setIsLoadingComments(false);
      }
    }
  };

  const handleSubmitComment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!viewerUserId) {
      onRequireAuth?.();
      return;
    }
    const trimmed = commentBody.trim();
    if (!onAddComment || !trimmed || isSubmittingComment) return;
    setIsSubmittingComment(true);
    setCommentsError(null);
    try {
      const result = await onAddComment(post.id, {
        body: trimmed,
        parentCommentId: replyTarget?.commentId ?? null,
      });
      setComments((prev) => [...prev, result.comment]);
      setCommentsLoaded(true);
      setCommentBody('');
      setReplyTarget(null);
    } catch (err) {
      setCommentsError(
        err instanceof Error ? err.message : 'Unable to post comment.',
      );
    } finally {
      setIsSubmittingComment(false);
    }
  };

  const handleDeleteComment = async (commentId: string) => {
    if (!onDeleteComment || deletingCommentId) return;
    setDeletingCommentId(commentId);
    setCommentsError(null);
    try {
      await onDeleteComment(post.id, commentId);
      setComments((prev) => {
        const toDelete = collectDescendantCommentIds(prev, commentId);
        return prev.filter((c) => !toDelete.has(c.id));
      });
    } catch (err) {
      setCommentsError(
        err instanceof Error ? err.message : 'Unable to delete comment.',
      );
    } finally {
      setDeletingCommentId(null);
    }
  };

  const handleToggleCommentLike = async (comment: PostComment) => {
    if (!viewerUserId) {
      onRequireAuth?.();
      return;
    }
    if (!onToggleCommentLike || pendingCommentLikes.has(comment.id)) return;

    const previousComments = comments;
    const nextLiked = !comment.viewerLiked;
    const nextCount = nextLiked
      ? comment.likeCount + 1
      : Math.max(0, comment.likeCount - 1);

    setComments((prev) =>
      prev.map((c) =>
        c.id === comment.id
          ? { ...c, viewerLiked: nextLiked, likeCount: nextCount }
          : c,
      ),
    );
    setPendingCommentLikes((prev) => new Set(prev).add(comment.id));

    try {
      const res = await onToggleCommentLike(
        post.id,
        comment.id,
        comment.viewerLiked,
      );
      setComments((prev) =>
        prev.map((c) =>
          c.id === comment.id
            ? { ...c, viewerLiked: res.viewerLiked, likeCount: res.likeCount }
            : c,
        ),
      );
    } catch (err) {
      setComments(previousComments);
      setCommentsError(
        err instanceof Error ? err.message : 'Unable to update comment like.',
      );
    } finally {
      setPendingCommentLikes((prev) => {
        const next = new Set(prev);
        next.delete(comment.id);
        return next;
      });
    }
  };

  const bookContent = (
    <div className="flex w-full items-start gap-3">
      <BookCover
        coverUrl={post.book.coverUrl}
        title={post.book.title}
        size="sm"
      />
      <div className="min-w-0 flex-1 space-y-1 text-left">
        <span
          data-testid="post-headline"
          className="type-badge inline-block rounded-[var(--theme-radius-pill)] border border-[var(--theme-accent-primary)]/40 bg-[var(--theme-accent-primary)]/15 px-2.5 py-0.5 text-[var(--theme-accent-primary)]"
        >
          {headline}
        </span>
        <h3 className="type-item truncate text-[var(--theme-text-primary)]">
          {post.book.title}
        </h3>
        <p className="type-caption truncate text-[var(--theme-text-secondary)]">
          {post.book.authors.length > 0
            ? post.book.authors.join(', ')
            : 'Unknown author'}
        </p>
        {progressInfo !== null && (
          <div className="flex items-center gap-2 pt-1">
            {progressInfo.percentage !== null && (
              <div className="h-1.5 min-w-0 flex-1 overflow-hidden rounded-full border border-[var(--theme-border-subtle)] bg-[var(--theme-bg-input)]">
                <div
                  className="h-full rounded-full bg-[var(--theme-accent-primary)]"
                  style={{ width: `${Math.max(4, progressInfo.percentage)}%` }}
                />
              </div>
            )}
            <span
              data-testid={`post-progress-label-${post.id}`}
              className="type-badge shrink-0 tabular-nums text-[var(--theme-text-secondary)]"
            >
              {progressInfo.label}
            </span>
          </div>
        )}
      </div>
      {onOpenBook && (
        <ChevronRight className="mt-1 h-4 w-4 shrink-0 text-[var(--theme-text-muted)]" />
      )}
    </div>
  );

  return (
    <article
      className="theme-panel space-y-3 p-4"
      data-testid={`activity-post-card-${post.id}`}
    >
      <div className="flex items-start justify-between gap-2">
        <button
          type="button"
          onClick={() => onOpenProfile?.(post.author.handle)}
          data-testid={`post-author-${post.id}`}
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
          {post.visibility === 'followers' && (
            <span
              data-testid={`post-visibility-${post.id}`}
              className="type-badge inline-flex items-center gap-1 rounded-[var(--theme-radius-pill)] border border-[var(--theme-border-subtle)] bg-[var(--theme-bg-elevated)] px-2 py-0.5 text-[var(--theme-text-secondary)]"
            >
              <Users className="h-3 w-3" />
              Followers
            </span>
          )}
          {post.visibility === 'private' && (
            <span
              data-testid={`post-visibility-${post.id}`}
              className="type-badge inline-flex items-center gap-1 rounded-[var(--theme-radius-pill)] border border-[var(--theme-border-subtle)] bg-[var(--theme-bg-elevated)] px-2 py-0.5 text-[var(--theme-text-secondary)]"
            >
              <Lock className="h-3 w-3" />
              Only me
            </span>
          )}
          <span className="type-badge text-[var(--theme-text-muted)]">
            {formatRelativeTime(post.createdAt)}
          </span>
          {hasMenuActions && (
            <div ref={menuContainerRef} className="relative">
              <button
                ref={menuButtonRef}
                type="button"
                disabled={isBusy}
                onClick={() => setMenuOpen((prev) => !prev)}
                aria-label="Post actions"
                aria-haspopup="menu"
                aria-expanded={menuOpen}
                aria-controls={`post-actions-menu-${post.id}`}
                data-testid={`post-menu-button-${post.id}`}
                className="-my-1.5 -mr-1.5 flex min-h-[36px] min-w-[36px] items-center justify-center rounded-[var(--theme-radius-button)] text-[var(--theme-text-muted)] transition-colors hover:bg-[var(--theme-bg-elevated)] hover:text-[var(--theme-text-primary)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--theme-accent-primary)]/70 disabled:opacity-40"
              >
                <MoreHorizontal className="h-4 w-4" aria-hidden="true" />
              </button>

              {menuOpen && (
                <div
                  id={`post-actions-menu-${post.id}`}
                  role="menu"
                  aria-label="Post actions"
                  data-testid={`post-menu-${post.id}`}
                  className="absolute top-full right-0 z-20 mt-1 min-w-[144px] overflow-hidden rounded-[var(--theme-radius-card)] border border-[var(--theme-border-strong)] bg-[var(--theme-bg-elevated)] py-1 shadow-[var(--theme-shadow-panel)]"
                >
                  {onUpdate && (
                    <button
                      type="button"
                      role="menuitem"
                      disabled={isBusy}
                      onClick={() => {
                        setMenuOpen(false);
                        setEditNote(post.note ?? '');
                        setEditVisibility(post.visibility);
                        setIsEditing(true);
                      }}
                      data-testid={`post-edit-button-${post.id}`}
                      className="type-control-sm flex min-h-[40px] w-full items-center gap-2 px-3 py-2 text-left text-[var(--theme-text-primary)] transition-colors hover:bg-[var(--theme-bg-panel-muted)] disabled:opacity-40"
                    >
                      <Pencil className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      Edit
                    </button>
                  )}
                  {onUpdate && onDelete && (
                    <div className="my-0.5 border-t border-[var(--theme-border-subtle)]" />
                  )}
                  {onDelete && (
                    <button
                      type="button"
                      role="menuitem"
                      disabled={isBusy}
                      onClick={() => {
                        setMenuOpen(false);
                        void handleDelete();
                      }}
                      data-testid={`post-delete-button-${post.id}`}
                      className="type-control-sm flex min-h-[40px] w-full items-center gap-2 px-3 py-2 text-left text-[var(--theme-danger)] transition-colors hover:bg-[var(--theme-danger)]/15 disabled:opacity-40"
                    >
                      <Trash2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      Delete
                    </button>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {onOpenBook ? (
        <button
          type="button"
          onClick={() => onOpenBook(post)}
          data-testid={`post-book-button-${post.id}`}
          aria-label={`View details for ${post.book.title}`}
          className="-mx-1.5 w-[calc(100%+0.75rem)] rounded-[var(--theme-radius-card)] p-1.5 text-left transition-colors hover:bg-[var(--theme-bg-elevated)]/60 active:bg-[var(--theme-bg-elevated)]"
        >
          {bookContent}
        </button>
      ) : (
        bookContent
      )}

      {!isEditing && post.note && (
        <blockquote
          data-testid="post-note"
          className="type-caption rounded-[var(--theme-radius-card)] border-l-2 border-[var(--theme-accent-primary)] bg-[var(--theme-bg-panel-muted)] px-3 py-2 leading-relaxed text-[var(--theme-text-secondary)]"
        >
          {post.note}
        </blockquote>
      )}

      {isEditing && (
        <form
          onSubmit={handleSaveEdit}
          className="space-y-2 border-t border-[var(--theme-border-subtle)] pt-2.5"
        >
          <textarea
            rows={2}
            maxLength={POST_NOTE_MAX_LENGTH}
            value={editNote}
            onChange={(e) => setEditNote(e.target.value)}
            placeholder="Add a note..."
            data-testid={`post-edit-note-input-${post.id}`}
            className="theme-input type-caption w-full px-3 py-2"
          />
          <div className="flex items-center justify-between gap-2">
            <select
              value={editVisibility}
              onChange={(e) =>
                setEditVisibility(e.target.value as PostVisibility)
              }
              data-testid={`post-edit-visibility-${post.id}`}
              className="theme-input type-control-sm min-h-[34px] px-2 font-medium"
            >
              <option value="inherit">Default</option>
              <option value="followers">Followers</option>
              <option value="private">Only me</option>
            </select>
            <div className="flex gap-1.5">
              <button
                type="button"
                disabled={isBusy}
                onClick={() => setIsEditing(false)}
                data-testid={`post-edit-cancel-${post.id}`}
                className="theme-button-secondary type-control-sm min-h-[34px] px-3"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={isBusy}
                data-testid={`post-edit-save-${post.id}`}
                className="theme-button-primary type-control-sm min-h-[34px] px-3"
              >
                Save
              </button>
            </div>
          </div>
        </form>
      )}

      {!isEditing && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--theme-border-subtle)] pt-2">
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              disabled={pendingReactions.has('heart')}
              onClick={() => void handleReactionClick('heart')}
              data-testid={`post-heart-button-${post.id}`}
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
                data-testid={`post-reaction-pill-${post.id}-${item.reaction}`}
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

            {onToggleReaction && (
              <button
                type="button"
                onClick={() => {
                  if (!viewerUserId) {
                    onRequireAuth?.();
                    return;
                  }
                  setPickerOpen((prev) => !prev);
                }}
                data-testid={`post-reaction-picker-toggle-${post.id}`}
                aria-label="Add reaction"
                aria-expanded={pickerOpen}
                className="type-control-sm inline-flex min-h-[32px] items-center justify-center rounded-[var(--theme-radius-pill)] border border-[var(--theme-border-subtle)] bg-[var(--theme-bg-elevated)] px-2 text-[var(--theme-text-secondary)] hover:text-[var(--theme-text-primary)]"
              >
                <SmilePlus className="h-3.5 w-3.5" />
              </button>
            )}

            <button
              type="button"
              onClick={() => void handleToggleComments()}
              data-testid={`post-comments-toggle-${post.id}`}
              aria-expanded={commentsOpen}
              className={`type-control-sm inline-flex min-h-[32px] items-center gap-1 rounded-[var(--theme-radius-pill)] border px-2.5 transition-colors ${
                commentsOpen
                  ? 'border-[var(--theme-accent-primary)] bg-[var(--theme-accent-primary)]/15 text-[var(--theme-accent-primary)]'
                  : 'border-[var(--theme-border-subtle)] bg-[var(--theme-bg-elevated)] text-[var(--theme-text-secondary)] hover:text-[var(--theme-text-primary)]'
              }`}
            >
              <MessageCircle className="h-3.5 w-3.5" />
              <span className="tabular-nums">
                {post.commentCount > 0 ? post.commentCount : 'Comment'}
              </span>
            </button>
          </div>
        </div>
      )}

      {pickerOpen && !isEditing && (
        <div
          data-testid={`post-reaction-picker-${post.id}`}
          className="flex flex-wrap items-center gap-1.5 rounded-[var(--theme-radius-card)] border border-[var(--theme-border-subtle)] bg-[var(--theme-bg-panel-muted)] p-1.5"
        >
          {REACTION_KINDS.map((kind) => {
            const active = post.reactions.some(
              (r) => r.reaction === kind && r.viewerReacted,
            );
            return (
              <button
                key={kind}
                type="button"
                disabled={pendingReactions.has(kind)}
                onClick={() => void handleReactionClick(kind)}
                data-testid={`post-reaction-option-${post.id}-${kind}`}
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

      {!commentsOpen && !isEditing && post.topComment && (
        <button
          type="button"
          onClick={() => void handleToggleComments()}
          data-testid={`post-top-comment-preview-${post.id}`}
          className="w-full space-y-1 rounded-[var(--theme-radius-card)] bg-[var(--theme-bg-panel-muted)] px-3 py-2 text-left transition-colors hover:bg-[var(--theme-bg-elevated)]"
        >
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0 truncate">
              <span className="type-caption font-semibold text-[var(--theme-text-primary)]">
                {post.topComment.author.displayName}
              </span>{' '}
              <span className="type-badge text-[var(--theme-text-muted)]">
                @{post.topComment.author.handle}
              </span>
            </div>
            <span
              data-testid={`post-top-comment-likes-${post.id}`}
              className="type-badge inline-flex shrink-0 items-center gap-1 tabular-nums text-[var(--theme-accent-primary)]"
            >
              <Heart className="h-3 w-3 fill-current" />
              {post.topComment.likeCount}
            </span>
          </div>
          <p className="type-caption line-clamp-2 leading-relaxed text-[var(--theme-text-secondary)]">
            {post.topComment.body}
          </p>
          {post.commentCount > 1 && (
            <span className="type-badge block text-[var(--theme-text-muted)]">
              View all {post.commentCount} comments
            </span>
          )}
        </button>
      )}

      {commentsOpen && !isEditing && (
        <div
          data-testid={`post-comments-section-${post.id}`}
          className="space-y-2.5 border-t border-[var(--theme-border-subtle)] pt-2.5"
        >
          {isLoadingComments ? (
            <p className="type-caption text-[var(--theme-text-muted)]">
              Loading comments...
            </p>
          ) : commentsError ? (
            <p className="type-caption text-[var(--theme-danger)]">
              {commentsError}
            </p>
          ) : threads.length === 0 ? (
            <p className="type-caption text-[var(--theme-text-muted)]">
              No comments yet. Start the conversation!
            </p>
          ) : (
            <div className="space-y-2.5">
              {threads.map(({ root, replies }) => {
                const canDeleteRoot =
                  Boolean(viewerUserId) &&
                  (viewerUserId === root.author.id || isAuthor);

                return (
                  <div key={root.id} className="space-y-2">
                    <div
                      data-testid={`post-comment-${root.id}`}
                      className={`rounded-[var(--theme-radius-card)] bg-[var(--theme-bg-panel-muted)] px-3 py-2 transition-shadow ${
                        highlightedCommentId === root.id
                          ? 'ring-1 ring-[var(--theme-accent-primary)]'
                          : ''
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <button
                          type="button"
                          onClick={() => onOpenProfile?.(root.author.handle)}
                          className="min-w-0 truncate text-left"
                        >
                          <span className="type-caption font-semibold text-[var(--theme-text-primary)]">
                            {root.author.displayName}
                          </span>{' '}
                          <span className="type-badge text-[var(--theme-text-muted)]">
                            @{root.author.handle}
                          </span>
                        </button>
                        <span className="type-badge shrink-0 text-[var(--theme-text-muted)]">
                          {formatRelativeTime(root.createdAt)}
                        </span>
                      </div>
                      <p className="type-caption mt-1 leading-relaxed text-[var(--theme-text-secondary)]">
                        {root.body}
                      </p>
                      <div className="mt-1.5 flex items-center gap-3">
                        {onToggleCommentLike && (
                          <button
                            type="button"
                            disabled={pendingCommentLikes.has(root.id)}
                            onClick={() => void handleToggleCommentLike(root)}
                            data-testid={`post-comment-like-${root.id}`}
                            aria-pressed={root.viewerLiked}
                            className={`type-badge inline-flex items-center gap-1 transition-colors disabled:opacity-50 ${
                              root.viewerLiked
                                ? 'text-[var(--theme-accent-primary)]'
                                : 'text-[var(--theme-text-secondary)] hover:text-[var(--theme-accent-primary)]'
                            }`}
                          >
                            <Heart
                              className={`h-3 w-3 ${root.viewerLiked ? 'fill-current' : ''}`}
                            />
                            {root.likeCount > 0 ? (
                              <span className="tabular-nums">{root.likeCount}</span>
                            ) : (
                              <span>Like</span>
                            )}
                          </button>
                        )}
                        {viewerUserId && onAddComment && (
                          <button
                            type="button"
                            onClick={() =>
                              setReplyTarget({
                                commentId: root.id,
                                handle: root.author.handle,
                                snippet: root.body,
                              })
                            }
                            data-testid={`post-comment-reply-${root.id}`}
                            className="type-badge text-[var(--theme-text-secondary)] hover:text-[var(--theme-accent-primary)]"
                          >
                            Reply
                          </button>
                        )}
                        {canDeleteRoot && onDeleteComment && (
                          <button
                            type="button"
                            disabled={deletingCommentId === root.id}
                            onClick={() => void handleDeleteComment(root.id)}
                            data-testid={`post-comment-delete-${root.id}`}
                            className="type-badge text-[var(--theme-danger)] hover:underline disabled:opacity-50"
                          >
                            Delete
                          </button>
                        )}
                      </div>
                    </div>

                    {replies.length > 0 && (
                      <div className="ml-4 space-y-2 border-l-2 border-[var(--theme-border-subtle)] pl-3">
                        {replies.map(({ comment: reply, replyTo }) => {
                          const canDeleteReply =
                            Boolean(viewerUserId) &&
                            (viewerUserId === reply.author.id || isAuthor);

                          return (
                            <div
                              key={reply.id}
                              data-testid={`post-comment-${reply.id}`}
                              className={`rounded-[var(--theme-radius-card)] bg-[var(--theme-bg-panel-muted)] px-3 py-2 transition-shadow ${
                                highlightedCommentId === reply.id
                                  ? 'ring-1 ring-[var(--theme-accent-primary)]'
                                  : ''
                              }`}
                            >
                              {replyTo && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setHighlightedCommentId(replyTo.commentId);
                                    window.setTimeout(() => {
                                      setHighlightedCommentId((curr) =>
                                        curr === replyTo.commentId
                                          ? null
                                          : curr,
                                      );
                                    }, 1200);
                                    document
                                      .querySelector(
                                        `[data-testid="post-comment-${replyTo.commentId}"]`,
                                      )
                                      ?.scrollIntoView({
                                        behavior: 'smooth',
                                        block: 'nearest',
                                      });
                                  }}
                                  data-testid={`post-comment-reply-context-${reply.id}`}
                                  className="mb-1.5 flex w-full min-w-0 items-center gap-1.5 rounded-[var(--theme-radius-button)] border-l-2 border-[var(--theme-accent-primary)]/60 bg-[var(--theme-bg-elevated)]/70 px-2 py-1 text-left transition-colors hover:bg-[var(--theme-bg-elevated)]"
                                >
                                  <CornerDownRight className="h-3 w-3 shrink-0 text-[var(--theme-accent-primary)]" />
                                  <span className="type-badge shrink-0 font-semibold text-[var(--theme-text-secondary)]">
                                    @{replyTo.authorHandle}
                                  </span>
                                  <span className="type-badge min-w-0 truncate text-[var(--theme-text-muted)]">
                                    {replyTo.bodySnippet}
                                  </span>
                                </button>
                              )}
                              <div className="flex items-center justify-between gap-2">
                                <button
                                  type="button"
                                  onClick={() =>
                                    onOpenProfile?.(reply.author.handle)
                                  }
                                  className="min-w-0 truncate text-left"
                                >
                                  <span className="type-caption font-semibold text-[var(--theme-text-primary)]">
                                    {reply.author.displayName}
                                  </span>{' '}
                                  <span className="type-badge text-[var(--theme-text-muted)]">
                                    @{reply.author.handle}
                                  </span>
                                </button>
                                <span className="type-badge shrink-0 text-[var(--theme-text-muted)]">
                                  {formatRelativeTime(reply.createdAt)}
                                </span>
                              </div>
                              <p className="type-caption mt-1 leading-relaxed text-[var(--theme-text-secondary)]">
                                {reply.body}
                              </p>
                              <div className="mt-1.5 flex items-center gap-3">
                                {onToggleCommentLike && (
                                  <button
                                    type="button"
                                    disabled={pendingCommentLikes.has(reply.id)}
                                    onClick={() =>
                                      void handleToggleCommentLike(reply)
                                    }
                                    data-testid={`post-comment-like-${reply.id}`}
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
                                      <span className="tabular-nums">
                                        {reply.likeCount}
                                      </span>
                                    ) : (
                                      <span>Like</span>
                                    )}
                                  </button>
                                )}
                                {viewerUserId && onAddComment && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setReplyTarget({
                                        commentId: reply.id,
                                        handle: reply.author.handle,
                                        snippet: reply.body,
                                      })
                                    }
                                    data-testid={`post-comment-reply-${reply.id}`}
                                    className="type-badge text-[var(--theme-text-secondary)] hover:text-[var(--theme-accent-primary)]"
                                  >
                                    Reply
                                  </button>
                                )}
                                {canDeleteReply && onDeleteComment && (
                                  <button
                                    type="button"
                                    disabled={deletingCommentId === reply.id}
                                    onClick={() =>
                                      void handleDeleteComment(reply.id)
                                    }
                                    data-testid={`post-comment-delete-${reply.id}`}
                                    className="type-badge text-[var(--theme-danger)] hover:underline disabled:opacity-50"
                                  >
                                    Delete
                                  </button>
                                )}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          {viewerUserId && onAddComment ? (
            <form onSubmit={handleSubmitComment} className="space-y-1.5 pt-1">
              {replyTarget && (
                <div className="flex items-center justify-between gap-2 rounded-[var(--theme-radius-button)] bg-[var(--theme-bg-elevated)] px-2.5 py-1">
                  <div className="flex min-w-0 items-center gap-1.5">
                    <span className="type-badge shrink-0 text-[var(--theme-text-secondary)]">
                      Replying to @{replyTarget.handle}
                    </span>
                    <span className="type-badge min-w-0 truncate text-[var(--theme-text-muted)]">
                      {replyTarget.snippet}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setReplyTarget(null)}
                    data-testid={`post-comment-reply-cancel-${post.id}`}
                    aria-label="Cancel reply"
                    className="shrink-0 text-[var(--theme-text-muted)] hover:text-[var(--theme-text-primary)]"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
              )}
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  maxLength={POST_COMMENT_MAX_LENGTH}
                  value={commentBody}
                  onChange={(e) => setCommentBody(e.target.value)}
                  placeholder={
                    replyTarget
                      ? `Reply to @${replyTarget.handle}...`
                      : 'Add a comment...'
                  }
                  data-testid={`post-comment-input-${post.id}`}
                  className="theme-input type-caption min-h-[36px] flex-1 px-3 py-1.5"
                />
                <button
                  type="submit"
                  disabled={isSubmittingComment || commentBody.trim().length === 0}
                  data-testid={`post-comment-submit-${post.id}`}
                  aria-label="Send comment"
                  className="theme-button-primary type-control-sm inline-flex min-h-[36px] shrink-0 items-center justify-center px-3 disabled:opacity-40"
                >
                  <Send className="h-3.5 w-3.5" />
                </button>
              </div>
            </form>
          ) : (
            !viewerUserId &&
            onRequireAuth && (
              <button
                type="button"
                onClick={onRequireAuth}
                className="type-badge text-[var(--theme-accent-primary)] hover:underline"
              >
                Sign in to react or comment
              </button>
            )
          )}
        </div>
      )}
    </article>
  );
};
