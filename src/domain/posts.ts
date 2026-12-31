import type { ValidationResult } from './auth';
import type { LibraryBook, ReadingProgress, ReadingState, ReadingStatus } from './models';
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
export const SESSION_COALESCE_WINDOW_MS = 900_000;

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
