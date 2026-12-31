import type { ValidationResult } from './auth';
import type { LibraryBook, ReadingProgress, ReadingState, ReadingStatus } from './models';
import { computeProgressPercentage } from './reading';
import type { UserSummary } from './social';

export const POST_TYPES = [
  'reading_progress',
  'book_started',
  'book_finished',
  'book_dnf',
  'book_added',
] as const;
export type PostType = (typeof POST_TYPES)[number];

export const POST_VISIBILITIES = ['inherit', 'followers', 'private'] as const;
export type PostVisibility = (typeof POST_VISIBILITIES)[number];

export const POST_NOTE_MAX_LENGTH = 500;
export const POST_COMMENT_MAX_LENGTH = 500;
export const SESSION_COALESCE_WINDOW_MS = 900_000;

export const REACTION_KINDS = ['heart', 'fire', 'clap', 'mindblown', 'book'] as const;
export type ReactionKind = (typeof REACTION_KINDS)[number];

export const REACTION_META: Record<
  ReactionKind,
  { readonly emoji: string; readonly label: string }
> = {
  heart: { emoji: '❤️', label: 'Like' },
  fire: { emoji: '🔥', label: 'On fire' },
  clap: { emoji: '👏', label: 'Bravo' },
  mindblown: { emoji: '🤯', label: 'Mind blown' },
  book: { emoji: '📖', label: 'Great read' },
};

export function isReactionKind(value: unknown): value is ReactionKind {
  return typeof value === 'string' && (REACTION_KINDS as readonly string[]).includes(value);
}

export interface PostReactionSummary {
  readonly reaction: ReactionKind;
  readonly count: number;
  readonly viewerReacted: boolean;
}

export interface PostCommentAuthor {
  readonly id: string;
  readonly handle: string;
  readonly displayName: string;
  readonly avatarUrl: string | null;
}

export interface PostComment {
  readonly id: string;
  readonly postId: string;
  readonly parentCommentId: string | null;
  readonly author: PostCommentAuthor;
  readonly body: string;
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly likeCount: number;
  readonly viewerLiked: boolean;
}

export interface CreateCommentInput {
  readonly body: string;
  readonly parentCommentId?: string | null;
}

export interface CreateCommentResult {
  readonly comment: PostComment;
  readonly commentCount: number;
}

export interface DeleteCommentResult {
  readonly commentCount: number;
  readonly topComment: PostComment | null;
}

export interface CommentLikeMutationResult {
  readonly commentId: string;
  readonly likeCount: number;
  readonly viewerLiked: boolean;
  readonly topComment: PostComment | null;
}

export interface CommentReplyTarget {
  readonly commentId: string;
  readonly authorHandle: string;
  readonly authorDisplayName: string;
  readonly bodySnippet: string;
}

export interface ThreadReplyItem {
  readonly comment: PostComment;
  readonly replyTo: CommentReplyTarget | null;
}

export interface CommentThread {
  readonly root: PostComment;
  readonly replies: readonly ThreadReplyItem[];
}

export interface PostBookSnapshot {
  readonly title: string;
  readonly authors: readonly string[];
  readonly coverUrl: string | null;
  readonly isbn13: string | null;
  readonly pageCount: number | null;
}

export interface ReadingProgressPayload {
  readonly type: 'reading_progress';
  readonly from: ReadingProgress | null;
  readonly to: ReadingProgress;
  readonly deltaPages: number | null;
  readonly deltaPct: number | null;
}

export interface BookStartedPayload {
  readonly type: 'book_started';
  readonly fromStatus: ReadingStatus;
}

export interface BookFinishedPayload {
  readonly type: 'book_finished';
  readonly startedAt: string | null;
  readonly finishedAt: string | null;
  readonly pageCount: number | null;
}

export interface BookDnfPayload {
  readonly type: 'book_dnf';
  readonly atProgress: ReadingProgress | null;
}

export interface BookAddedPayload {
  readonly type: 'book_added';
  readonly caseName: string | null;
  readonly shelfName: string | null;
}

export type PostPayload =
  | ReadingProgressPayload
  | BookStartedPayload
  | BookFinishedPayload
  | BookDnfPayload
  | BookAddedPayload;

export interface PostAuthorSummary extends UserSummary {
  readonly followsViewer: boolean;
}

export interface ActivityPost {
  readonly id: string;
  readonly author: PostAuthorSummary;
  readonly type: PostType;
  readonly libraryId: string | null;
  readonly libraryBookId: string | null;
  readonly book: PostBookSnapshot;
  readonly payload: PostPayload;
  readonly note: string | null;
  readonly visibility: PostVisibility;
  readonly clientSessionKey: string | null;
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly reactions: readonly PostReactionSummary[];
  readonly commentCount: number;
  readonly topComment: PostComment | null;
}

export interface FeedPage {
  readonly posts: readonly ActivityPost[];
  readonly nextCursor: string | null;
}

export interface CreatePostInput {
  readonly type: PostType;
  readonly libraryId?: string | null;
  readonly libraryBookId?: string | null;
  readonly book: PostBookSnapshot;
  readonly payload: PostPayload;
  readonly note?: string | null;
  readonly visibility?: PostVisibility;
  readonly clientSessionKey?: string | null;
}

export interface UpdatePostInput {
  readonly note?: string | null;
  readonly visibility?: PostVisibility;
}

export interface CreatePostResult {
  readonly post: ActivityPost;
  readonly coalesced: boolean;
}

export function isPostType(value: unknown): value is PostType {
  return typeof value === 'string' && (POST_TYPES as readonly string[]).includes(value);
}

export function isPostVisibility(value: unknown): value is PostVisibility {
  return typeof value === 'string' && (POST_VISIBILITIES as readonly string[]).includes(value);
}

export function validatePostNote(raw: string | null | undefined): ValidationResult<string | null> {
  if (raw === null || raw === undefined) {
    return { ok: true, value: null };
  }
  const trimmed = raw.trim();
  if (trimmed.length === 0) {
    return { ok: true, value: null };
  }
  if (trimmed.length > POST_NOTE_MAX_LENGTH) {
    return {
      ok: false,
      error: `Note must be at most ${POST_NOTE_MAX_LENGTH} characters.`,
    };
  }
  return { ok: true, value: trimmed };
}

export function validatePostCommentBody(
  raw: string | null | undefined,
): ValidationResult<string> {
  if (typeof raw !== 'string') {
    return { ok: false, error: 'Comment cannot be empty.' };
  }
  const trimmed = raw.trim();
  if (trimmed.length === 0) {
    return { ok: false, error: 'Comment cannot be empty.' };
  }
  if (trimmed.length > POST_COMMENT_MAX_LENGTH) {
    return {
      ok: false,
      error: `Comment must be at most ${POST_COMMENT_MAX_LENGTH} characters.`,
    };
  }
  return { ok: true, value: trimmed };
}

export function applyOptimisticReactionToggle(
  reactions: readonly PostReactionSummary[],
  reaction: ReactionKind,
): readonly PostReactionSummary[] {
  const existing = reactions.find((r) => r.reaction === reaction);
  let next: PostReactionSummary[];

  if (existing) {
    if (existing.viewerReacted) {
      next = reactions
        .map((r) =>
          r.reaction === reaction
            ? { ...r, count: r.count - 1, viewerReacted: false }
            : r,
        )
        .filter((r) => r.count > 0);
    } else {
      next = reactions.map((r) =>
        r.reaction === reaction
          ? { ...r, count: r.count + 1, viewerReacted: true }
          : r,
      );
    }
  } else {
    next = [...reactions, { reaction, count: 1, viewerReacted: true }];
  }

  return [...next].sort((a, b) => {
    if (b.count !== a.count) return b.count - a.count;
    return REACTION_KINDS.indexOf(a.reaction) - REACTION_KINDS.indexOf(b.reaction);
  });
}

export function groupCommentsIntoThreads(
  comments: readonly PostComment[],
): readonly CommentThread[] {
  const byId = new Map<string, PostComment>();
  for (const comment of comments) {
    byId.set(comment.id, comment);
  }

  const resolveRootId = (comment: PostComment): string => {
    let current = comment;
    const visited = new Set<string>([current.id]);
    while (current.parentCommentId !== null) {
      const parent = byId.get(current.parentCommentId);
      if (!parent || visited.has(parent.id)) {
        break;
      }
      visited.add(parent.id);
      current = parent;
    }
    return current.id;
  };

  const roots: PostComment[] = [];
  const repliesByRoot = new Map<string, ThreadReplyItem[]>();

  for (const comment of comments) {
    const rootId = resolveRootId(comment);
    if (rootId === comment.id) {
      roots.push(comment);
      continue;
    }

    const directParent =
      comment.parentCommentId !== null
        ? byId.get(comment.parentCommentId)
        : undefined;
    const replyTo: CommentReplyTarget | null =
      directParent && directParent.id !== rootId
        ? {
            commentId: directParent.id,
            authorHandle: directParent.author.handle,
            authorDisplayName: directParent.author.displayName,
            bodySnippet: directParent.body,
          }
        : null;

    const list = repliesByRoot.get(rootId) ?? [];
    list.push({ comment, replyTo });
    repliesByRoot.set(rootId, list);
  }

  return roots.map((root) => ({
    root,
    replies: repliesByRoot.get(root.id) ?? [],
  }));
}

export function collectDescendantCommentIds(
  comments: readonly PostComment[],
  targetId: string,
): ReadonlySet<string> {
  const childrenByParent = new Map<string, string[]>();
  for (const comment of comments) {
    if (comment.parentCommentId !== null) {
      const children = childrenByParent.get(comment.parentCommentId) ?? [];
      children.push(comment.id);
      childrenByParent.set(comment.parentCommentId, children);
    }
  }

  const result = new Set<string>([targetId]);
  const queue: string[] = [targetId];
  while (queue.length > 0) {
    const currentId = queue.shift()!;
    for (const childId of childrenByParent.get(currentId) ?? []) {
      if (!result.has(childId)) {
        result.add(childId);
        queue.push(childId);
      }
    }
  }
  return result;
}

export function selectTopLikedComment(
  comments: readonly PostComment[],
): PostComment | null {
  const liked = comments.filter((c) => c.likeCount > 0);
  if (liked.length === 0) {
    return null;
  }
  const sorted = [...liked].sort((a, b) => {
    if (b.likeCount !== a.likeCount) {
      return b.likeCount - a.likeCount;
    }
    const aRootRank = a.parentCommentId === null ? 0 : 1;
    const bRootRank = b.parentCommentId === null ? 0 : 1;
    if (aRootRank !== bRootRank) {
      return aRootRank - bRootRank;
    }
    const timeCmp = a.createdAt.localeCompare(b.createdAt);
    if (timeCmp !== 0) {
      return timeCmp;
    }
    return a.id.localeCompare(b.id);
  });
  return sorted[0] ?? null;
}

export interface PostProgressDisplay {
  readonly percentage: number | null;
  readonly label: string;
}

function formatProgressEntry(
  progress: ReadingProgress,
  bookPageCount: number | null,
): PostProgressDisplay {
  const pct = computeProgressPercentage(progress, bookPageCount);
  if (progress.unit === 'page') {
    const total = progress.total ?? bookPageCount;
    if (total !== null && total > 0 && pct !== null) {
      return { percentage: pct, label: `${pct}% · p. ${progress.current}/${total}` };
    }
    return { percentage: null, label: `p. ${progress.current}` };
  }
  return { percentage: progress.value, label: `${progress.value}%` };
}

export function formatPostProgressLabel(
  post: Pick<ActivityPost, 'book' | 'payload'>,
): PostProgressDisplay | null {
  switch (post.payload.type) {
    case 'reading_progress':
      return formatProgressEntry(post.payload.to, post.book.pageCount);
    case 'book_finished': {
      const total = post.payload.pageCount ?? post.book.pageCount;
      return {
        percentage: 100,
        label: total !== null && total > 0 ? `100% · p. ${total}/${total}` : '100%',
      };
    }
    case 'book_dnf':
      return post.payload.atProgress
        ? formatProgressEntry(post.payload.atProgress, post.book.pageCount)
        : null;
    case 'book_started':
    case 'book_added':
      return null;
  }
}

export function buildBookFromPostSnapshot(post: ActivityPost): LibraryBook {
  let status: ReadingStatus = 'unread';
  let progress: ReadingProgress | null = null;
  let startedAt: string | null = null;
  let finishedAt: string | null = null;

  switch (post.payload.type) {
    case 'reading_progress':
      status = 'reading';
      progress = post.payload.to;
      break;
    case 'book_started':
      status = 'reading';
      startedAt = post.createdAt;
      break;
    case 'book_finished':
      status = 'read';
      startedAt = post.payload.startedAt;
      finishedAt = post.payload.finishedAt ?? post.createdAt;
      progress =
        (post.payload.pageCount ?? post.book.pageCount) !== null
          ? {
              unit: 'page',
              current: (post.payload.pageCount ?? post.book.pageCount)!,
              total: (post.payload.pageCount ?? post.book.pageCount)!,
            }
          : { unit: 'percentage', value: 100 };
      break;
    case 'book_dnf':
      status = 'dnf';
      progress = post.payload.atProgress;
      break;
    case 'book_added':
      status = 'unread';
      break;
  }

  return {
    id: post.libraryBookId ?? `snapshot-${post.id}`,
    isbn13: post.book.isbn13,
    isbn10: null,
    title: post.book.title,
    authors: [...post.book.authors],
    coverUrl: post.book.coverUrl,
    publishedYear: null,
    pageCount: post.book.pageCount,
    placement: null,
    reading: {
      status,
      progress,
      startedAt,
      finishedAt,
      updatedAt: post.updatedAt,
    },
    addedAt: post.createdAt,
  };
}

export function buildBookSnapshot(
  book: Pick<LibraryBook, 'title' | 'authors' | 'coverUrl' | 'isbn13' | 'pageCount'>,
): PostBookSnapshot {
  return {
    title: book.title,
    authors: [...book.authors],
    coverUrl: book.coverUrl,
    isbn13: book.isbn13,
    pageCount: book.pageCount,
  };
}

export function buildSessionCoalesceKey(
  bookId: string,
  type: PostType,
  nowMs: number = Date.now(),
): string {
  return `${bookId}:${type}:${Math.floor(nowMs / SESSION_COALESCE_WINDOW_MS)}`;
}

function areProgressEqual(a: ReadingProgress | null, b: ReadingProgress | null): boolean {
  if (a === null && b === null) return true;
  if (a === null || b === null) return false;
  if (a.unit !== b.unit) return false;
  if (a.unit === 'percentage' && b.unit === 'percentage') {
    return a.value === b.value;
  }
  if (a.unit === 'page' && b.unit === 'page') {
    return a.current === b.current && a.total === b.total;
  }
  return false;
}

export function computeReadingProgressDeltas(
  from: ReadingProgress | null,
  to: ReadingProgress,
  pageCount: number | null,
): { readonly deltaPages: number | null; readonly deltaPct: number | null } {
  if (to.unit === 'page') {
    const total = to.total ?? pageCount;
    const fromPage =
      from?.unit === 'page'
        ? from.current
        : from?.unit === 'percentage' && total && total > 0
          ? Math.round((from.value / 100) * total)
          : 0;
    const deltaPages = to.current - fromPage;

    const toPct = total && total > 0 ? Math.round((to.current / total) * 100) : null;
    const fromPct =
      from?.unit === 'percentage'
        ? from.value
        : from?.unit === 'page' && total && total > 0
          ? Math.round((from.current / total) * 100)
          : 0;
    const deltaPct = toPct !== null ? toPct - fromPct : null;

    return { deltaPages, deltaPct };
  }

  const fromTotal = from?.unit === 'page' ? (from.total ?? pageCount) : pageCount;
  const fromPct =
    from?.unit === 'percentage'
      ? from.value
      : from?.unit === 'page' && fromTotal && fromTotal > 0
        ? Math.round((from.current / fromTotal) * 100)
        : 0;
  const deltaPct = to.value - fromPct;
  const deltaPages =
    pageCount && pageCount > 0 ? Math.round((deltaPct / 100) * pageCount) : null;

  return { deltaPages, deltaPct };
}

export interface DeriveReadingActivityPostParams {
  readonly initial: ReadingState;
  readonly final: ReadingState;
  readonly book: LibraryBook;
  readonly libraryId: string | null;
  readonly note?: string | null;
  readonly visibility?: PostVisibility;
  readonly nowMs?: number;
}

export function deriveReadingActivityPost(
  params: DeriveReadingActivityPostParams,
): CreatePostInput | null {
  const { initial, final, book, libraryId, note, visibility, nowMs = Date.now() } = params;

  if (final.status === 'unread') {
    return null;
  }

  const snapshot = buildBookSnapshot(book);

  if (final.status === 'read' && initial.status !== 'read') {
    const type: PostType = 'book_finished';
    return {
      type,
      libraryId,
      libraryBookId: book.id,
      book: snapshot,
      payload: {
        type,
        startedAt: final.startedAt,
        finishedAt: final.finishedAt,
        pageCount: book.pageCount,
      },
      note: note ?? null,
      visibility: visibility ?? 'inherit',
      clientSessionKey: buildSessionCoalesceKey(book.id, type, nowMs),
    };
  }

  if (final.status === 'dnf' && initial.status !== 'dnf') {
    const type: PostType = 'book_dnf';
    return {
      type,
      libraryId,
      libraryBookId: book.id,
      book: snapshot,
      payload: {
        type,
        atProgress: final.progress,
      },
      note: note ?? null,
      visibility: visibility ?? 'inherit',
      clientSessionKey: buildSessionCoalesceKey(book.id, type, nowMs),
    };
  }

  if (final.progress !== null && !areProgressEqual(initial.progress, final.progress)) {
    const type: PostType = 'reading_progress';
    const { deltaPages, deltaPct } = computeReadingProgressDeltas(
      initial.progress,
      final.progress,
      book.pageCount,
    );
    return {
      type,
      libraryId,
      libraryBookId: book.id,
      book: snapshot,
      payload: {
        type,
        from: initial.progress,
        to: final.progress,
        deltaPages,
        deltaPct,
      },
      note: note ?? null,
      visibility: visibility ?? 'inherit',
      clientSessionKey: buildSessionCoalesceKey(book.id, type, nowMs),
    };
  }

  if (final.status === 'reading' && initial.status !== 'reading') {
    const type: PostType = 'book_started';
    return {
      type,
      libraryId,
      libraryBookId: book.id,
      book: snapshot,
      payload: {
        type,
        fromStatus: initial.status,
      },
      note: note ?? null,
      visibility: visibility ?? 'inherit',
      clientSessionKey: buildSessionCoalesceKey(book.id, type, nowMs),
    };
  }

  const trimmedNote = note?.trim() ?? '';
  if (trimmedNote.length > 0 && final.status === 'reading') {
    const type: PostType = 'reading_progress';
    return {
      type,
      libraryId,
      libraryBookId: book.id,
      book: snapshot,
      payload: {
        type,
        from: initial.progress,
        to: final.progress ?? { unit: 'percentage', value: 0 },
        deltaPages: 0,
        deltaPct: 0,
      },
      note: trimmedNote,
      visibility: visibility ?? 'inherit',
      clientSessionKey: buildSessionCoalesceKey(book.id, type, nowMs),
    };
  }

  return null;
}

export function formatActivityHeadline(
  post: Pick<ActivityPost, 'type' | 'book' | 'payload'>,
): string {
  const title = post.book.title;

  switch (post.payload.type) {
    case 'book_finished':
      return `Finished ${title}`;
    case 'book_started':
      return `Started reading ${title}`;
    case 'book_dnf': {
      const progress = post.payload.atProgress;
      if (progress?.unit === 'percentage') {
        return `Stopped reading ${title} at ${progress.value}%`;
      }
      if (progress?.unit === 'page') {
        return `Stopped reading ${title} at p. ${progress.current}`;
      }
      return `Stopped reading ${title}`;
    }
    case 'book_added': {
      const { caseName, shelfName } = post.payload;
      if (caseName && shelfName) {
        return `Shelved ${title} in ${caseName} › ${shelfName}`;
      }
      if (caseName) {
        return `Shelved ${title} in ${caseName}`;
      }
      return `Added ${title} to library`;
    }
    case 'reading_progress': {
      const { deltaPages, deltaPct } = post.payload;
      if (deltaPages !== null && deltaPages > 0) {
        return `Read ${deltaPages} ${deltaPages === 1 ? 'page' : 'pages'} of ${title}`;
      }
      if (deltaPct !== null && deltaPct > 0) {
        return `Read ${deltaPct}% of ${title}`;
      }
      return `Updated progress on ${title}`;
    }
  }
}
