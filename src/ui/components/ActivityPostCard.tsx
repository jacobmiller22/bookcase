import React, { useState } from 'react';
import { Lock, Pencil, Trash2, Users } from 'lucide-react';
import {
  formatActivityHeadline,
  POST_NOTE_MAX_LENGTH,
  type ActivityPost,
  type PostVisibility,
  type UpdatePostInput,
} from '../../domain/posts';
import { computeProgressPercentage } from '../../domain/reading';
import { BookCover } from './BookCover';

interface ActivityPostCardProps {
  readonly post: ActivityPost;
  readonly isAuthor?: boolean;
  readonly onOpenProfile?: (handle: string) => void;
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
  onOpenProfile,
  onUpdate,
  onDelete,
}) => {
  const [isEditing, setIsEditing] = useState(false);
  const [editNote, setEditNote] = useState(post.note ?? '');
  const [editVisibility, setEditVisibility] = useState<PostVisibility>(
    post.visibility,
  );
  const [isBusy, setIsBusy] = useState(false);

  const headline = formatActivityHeadline(post);
  const progressPct =
    post.payload.type === 'reading_progress'
      ? computeProgressPercentage(post.payload.to, post.book.pageCount)
      : post.payload.type === 'book_finished'
        ? 100
        : null;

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
        </div>
      </div>

      <div className="flex items-start gap-3">
        <BookCover
          coverUrl={post.book.coverUrl}
          title={post.book.title}
          size="sm"
        />
        <div className="min-w-0 flex-1 space-y-1">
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
          {progressPct !== null && (
            <div className="pt-1">
              <div className="h-1.5 w-full overflow-hidden rounded-full border border-[var(--theme-border-subtle)] bg-[var(--theme-bg-input)]">
                <div
                  className="h-full rounded-full bg-[var(--theme-accent-primary)]"
                  style={{ width: `${Math.max(4, progressPct)}%` }}
                />
              </div>
            </div>
          )}
        </div>
      </div>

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

      {isAuthor && !isEditing && (onUpdate || onDelete) && (
        <div className="flex justify-end gap-2 border-t border-[var(--theme-border-subtle)] pt-2">
          {onUpdate && (
            <button
              type="button"
              disabled={isBusy}
              onClick={() => {
                setEditNote(post.note ?? '');
                setEditVisibility(post.visibility);
                setIsEditing(true);
              }}
              data-testid={`post-edit-button-${post.id}`}
              className="type-control-sm flex min-h-[32px] items-center gap-1 rounded-[var(--theme-radius-button)] px-2.5 text-[var(--theme-text-secondary)] hover:bg-[var(--theme-bg-elevated)] hover:text-[var(--theme-text-primary)]"
            >
              <Pencil className="h-3.5 w-3.5" />
              Edit
            </button>
          )}
          {onDelete && (
            <button
              type="button"
              disabled={isBusy}
              onClick={() => void handleDelete()}
              data-testid={`post-delete-button-${post.id}`}
              className="type-control-sm flex min-h-[32px] items-center gap-1 rounded-[var(--theme-radius-button)] px-2.5 text-[var(--theme-danger)] hover:bg-[var(--theme-danger)]/15"
            >
              <Trash2 className="h-3.5 w-3.5" />
              Delete
            </button>
          )}
        </div>
      )}
    </article>
  );
};
