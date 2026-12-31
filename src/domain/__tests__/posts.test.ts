import { describe, expect, it } from 'vitest';
import type { LibraryBook, ReadingState } from '../models';
import {
  applyOptimisticReactionToggle,
  buildBookFromPostSnapshot,
  buildBookSnapshot,
  buildSessionCoalesceKey,
  collectDescendantCommentIds,
  deriveReadingActivityPost,
  formatActivityHeadline,
  formatPostProgressLabel,
  groupCommentsIntoThreads,
  isPostType,
  isPostVisibility,
  isReactionKind,
  POST_COMMENT_MAX_LENGTH,
  POST_NOTE_MAX_LENGTH,
  selectTopLikedComment,
  type ActivityPost,
  type PostComment,
  validatePostCommentBody,
  validatePostNote,
} from '../posts';

function makeBook(overrides: Partial<LibraryBook> = {}): LibraryBook {
  return {
    id: 'book-1',
    isbn13: '9780441172719',
    isbn10: '0441172717',
    title: 'Dune',
    authors: ['Frank Herbert'],
    coverUrl: 'https://example.com/dune.jpg',
    publishedYear: 1965,
    pageCount: 400,
    placement: null,
    reading: {
      status: 'unread',
      progress: null,
      startedAt: null,
      finishedAt: null,
      updatedAt: null,
    },
    addedAt: '2026-12-01T00:00:00.000Z',
    ...overrides,
  };
}

function makeReading(overrides: Partial<ReadingState> = {}): ReadingState {
  return {
    status: 'unread',
    progress: null,
    startedAt: null,
    finishedAt: null,
    updatedAt: null,
    ...overrides,
  };
}

describe('domain/posts', () => {
  it('validates post types, visibilities, and notes', () => {
    expect(isPostType('reading_progress')).toBe(true);
    expect(isPostType('unknown')).toBe(false);
    expect(isPostVisibility('inherit')).toBe(true);
    expect(isPostVisibility('followers')).toBe(true);
    expect(isPostVisibility('private')).toBe(true);
    expect(isPostVisibility('public')).toBe(false);

    expect(validatePostNote(undefined)).toEqual({ ok: true, value: null });
    expect(validatePostNote('   ')).toEqual({ ok: true, value: null });
    expect(validatePostNote('  Great chapter!  ')).toEqual({
      ok: true,
      value: 'Great chapter!',
    });
    expect(validatePostNote('x'.repeat(POST_NOTE_MAX_LENGTH + 1)).ok).toBe(false);
  });

  it('builds book snapshots and 15-minute session coalesce keys', () => {
    const book = makeBook();
    expect(buildBookSnapshot(book)).toEqual({
      title: 'Dune',
      authors: ['Frank Herbert'],
      coverUrl: 'https://example.com/dune.jpg',
      isbn13: '9780441172719',
      pageCount: 400,
    });

    const key1 = buildSessionCoalesceKey('book-1', 'reading_progress', 900_000 * 10);
    const key2 = buildSessionCoalesceKey('book-1', 'reading_progress', 900_000 * 10 + 60_000);
    const key3 = buildSessionCoalesceKey('book-1', 'reading_progress', 900_000 * 11);
    expect(key1).toBe('book-1:reading_progress:10');
    expect(key2).toBe(key1);
    expect(key3).toBe('book-1:reading_progress:11');
  });

  it('deriveReadingActivityPost handles no-ops, unread resets, priority, and deltas', () => {
    const book = makeBook({ pageCount: 400 });

    // No-op returns null when note is empty or whitespace
    expect(
      deriveReadingActivityPost({
        initial: makeReading({ status: 'reading' }),
        final: makeReading({ status: 'reading' }),
        book,
        libraryId: 'lib-1',
      }),
    ).toBeNull();
    expect(
      deriveReadingActivityPost({
        initial: makeReading({ status: 'reading' }),
        final: makeReading({ status: 'reading' }),
        book,
        libraryId: 'lib-1',
        note: '   ',
      }),
    ).toBeNull();

    // Standalone note on a currently-reading book creates a reading_progress post
    const noteOnly = deriveReadingActivityPost({
      initial: makeReading({
        status: 'reading',
        progress: { unit: 'page', current: 120, total: 400 },
      }),
      final: makeReading({
        status: 'reading',
        progress: { unit: 'page', current: 120, total: 400 },
      }),
      book,
      libraryId: 'lib-1',
      note: '  Loving the worldbuilding  ',
      visibility: 'followers',
      nowMs: 900_000 * 2,
    });
    expect(noteOnly).toMatchObject({
      type: 'reading_progress',
      note: 'Loving the worldbuilding',
      visibility: 'followers',
      clientSessionKey: 'book-1:reading_progress:2',
      payload: {
        type: 'reading_progress',
        from: { unit: 'page', current: 120, total: 400 },
        to: { unit: 'page', current: 120, total: 400 },
        deltaPages: 0,
        deltaPct: 0,
      },
    });

    // Reset to unread returns null
    expect(
      deriveReadingActivityPost({
        initial: makeReading({ status: 'reading' }),
        final: makeReading({ status: 'unread' }),
        book,
        libraryId: 'lib-1',
      }),
    ).toBeNull();

    // book_finished takes priority over progress change
    const finished = deriveReadingActivityPost({
      initial: makeReading({
        status: 'reading',
        progress: { unit: 'page', current: 350, total: 400 },
      }),
      final: makeReading({
        status: 'read',
        progress: { unit: 'page', current: 400, total: 400 },
        finishedAt: '2026-12-30T00:00:00.000Z',
      }),
      book,
      libraryId: 'lib-1',
    });
    expect(finished?.type).toBe('book_finished');

    // book_dnf
    const dnf = deriveReadingActivityPost({
      initial: makeReading({ status: 'reading' }),
      final: makeReading({
        status: 'dnf',
        progress: { unit: 'percentage', value: 34 },
      }),
      book,
      libraryId: 'lib-1',
    });
    expect(dnf?.type).toBe('book_dnf');

    // reading_progress with exact deltas
    const progress = deriveReadingActivityPost({
      initial: makeReading({
        status: 'reading',
        progress: { unit: 'page', current: 100, total: 400 },
      }),
      final: makeReading({
        status: 'reading',
        progress: { unit: 'page', current: 148, total: 400 },
      }),
      book,
      libraryId: 'lib-1',
      note: 'Halfway there',
      visibility: 'followers',
      nowMs: 900_000 * 5,
    });
    expect(progress).toMatchObject({
      type: 'reading_progress',
      note: 'Halfway there',
      visibility: 'followers',
      clientSessionKey: 'book-1:reading_progress:5',
      payload: {
        type: 'reading_progress',
        deltaPages: 48,
        deltaPct: 12,
      },
    });

    // book_started
    const started = deriveReadingActivityPost({
      initial: makeReading({ status: 'unread' }),
      final: makeReading({ status: 'reading' }),
      book,
      libraryId: 'lib-1',
    });
    expect(started?.type).toBe('book_started');
  });

  it('formatActivityHeadline formats all post types cleanly', () => {
    const book = buildBookSnapshot(makeBook());
    expect(
      formatActivityHeadline({
        type: 'reading_progress',
        book,
        payload: {
          type: 'reading_progress',
          from: null,
          to: { unit: 'page', current: 48, total: 400 },
          deltaPages: 48,
          deltaPct: 12,
        },
      }),
    ).toBe('Read 48 pages of Dune');

    expect(
      formatActivityHeadline({
        type: 'book_finished',
        book,
        payload: {
          type: 'book_finished',
          startedAt: null,
          finishedAt: null,
          pageCount: 400,
        },
      }),
    ).toBe('Finished Dune');

    expect(
      formatActivityHeadline({
        type: 'book_dnf',
        book,
        payload: {
          type: 'book_dnf',
          atProgress: { unit: 'percentage', value: 34 },
        },
      }),
    ).toBe('Stopped reading Dune at 34%');

    expect(
      formatActivityHeadline({
        type: 'book_added',
        book,
        payload: {
          type: 'book_added',
          caseName: 'Living Room',
          shelfName: 'Top Shelf',
        },
      }),
    ).toBe('Shelved Dune in Living Room › Top Shelf');
  });

  it('validates reaction kinds and comment bodies', () => {
    expect(isReactionKind('heart')).toBe(true);
    expect(isReactionKind('fire')).toBe(true);
    expect(isReactionKind('thumbsup')).toBe(false);

    expect(validatePostCommentBody('').ok).toBe(false);
    expect(validatePostCommentBody('   ').ok).toBe(false);
    expect(validatePostCommentBody('  Great read!  ')).toEqual({
      ok: true,
      value: 'Great read!',
    });
    expect(
      validatePostCommentBody('x'.repeat(POST_COMMENT_MAX_LENGTH + 1)).ok,
    ).toBe(false);
  });

  it('formats explicit progress labels across post types', () => {
    const book = {
      title: 'Dune',
      authors: ['Frank Herbert'],
      coverUrl: null,
      isbn13: null,
      pageCount: 496,
    };

    expect(
      formatPostProgressLabel({
        book,
        payload: {
          type: 'reading_progress',
          from: null,
          to: { unit: 'page', current: 214, total: 496 },
          deltaPages: 40,
          deltaPct: 8,
        },
      }),
    ).toEqual({ percentage: 43, label: '43% · p. 214/496' });

    expect(
      formatPostProgressLabel({
        book: { ...book, pageCount: null },
        payload: {
          type: 'reading_progress',
          from: null,
          to: { unit: 'page', current: 214, total: null },
          deltaPages: 40,
          deltaPct: null,
        },
      }),
    ).toEqual({ percentage: null, label: 'p. 214' });

    expect(
      formatPostProgressLabel({
        book,
        payload: {
          type: 'reading_progress',
          from: null,
          to: { unit: 'percentage', value: 43 },
          deltaPages: null,
          deltaPct: 10,
        },
      }),
    ).toEqual({ percentage: 43, label: '43%' });

    expect(
      formatPostProgressLabel({
        book,
        payload: {
          type: 'book_finished',
          startedAt: null,
          finishedAt: null,
          pageCount: 496,
        },
      }),
    ).toEqual({ percentage: 100, label: '100% · p. 496/496' });

    expect(
      formatPostProgressLabel({
        book: { ...book, pageCount: null },
        payload: {
          type: 'book_finished',
          startedAt: null,
          finishedAt: null,
          pageCount: null,
        },
      }),
    ).toEqual({ percentage: 100, label: '100%' });

    expect(
      formatPostProgressLabel({
        book,
        payload: {
          type: 'book_dnf',
          atProgress: { unit: 'percentage', value: 34 },
        },
      }),
    ).toEqual({ percentage: 34, label: '34%' });

    expect(
      formatPostProgressLabel({
        book,
        payload: { type: 'book_dnf', atProgress: null },
      }),
    ).toBeNull();

    expect(
      formatPostProgressLabel({
        book,
        payload: { type: 'book_started', fromStatus: 'unread' },
      }),
    ).toBeNull();
  });

  it('toggles reactions optimistically and groups comments into 2-level threads', () => {
    const step1 = applyOptimisticReactionToggle([], 'heart');
    expect(step1).toEqual([{ reaction: 'heart', count: 1, viewerReacted: true }]);

    const step2 = applyOptimisticReactionToggle(
      [
        { reaction: 'heart', count: 1, viewerReacted: true },
        { reaction: 'fire', count: 2, viewerReacted: false },
      ],
      'fire',
    );
    expect(step2).toEqual([
      { reaction: 'fire', count: 3, viewerReacted: true },
      { reaction: 'heart', count: 1, viewerReacted: true },
    ]);

    const step3 = applyOptimisticReactionToggle(step1, 'heart');
    expect(step3).toEqual([]);

    const mkComment = (
      id: string,
      parentCommentId: string | null,
    ): PostComment => ({
      id,
      postId: 'post-1',
      parentCommentId,
      author: {
        id: 'u1',
        handle: 'alice',
        displayName: 'Alice',
        avatarUrl: null,
      },
      body: id,
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
      likeCount: 0,
      viewerLiked: false,
    });

    const threads = groupCommentsIntoThreads([
      mkComment('c1', null),
      mkComment('c2', 'c1'),
      mkComment('c3', 'c2'),
      mkComment('c4', 'c3'),
      mkComment('c5', null),
      mkComment('c6', 'missing-parent'),
    ]);
    expect(threads.map((t) => t.root.id)).toEqual(['c1', 'c5', 'c6']);
    expect(threads[0]!.replies).toEqual([
      { comment: mkComment('c2', 'c1'), replyTo: null },
      {
        comment: mkComment('c3', 'c2'),
        replyTo: {
          commentId: 'c2',
          authorHandle: 'alice',
          authorDisplayName: 'Alice',
          bodySnippet: 'c2',
        },
      },
      {
        comment: mkComment('c4', 'c3'),
        replyTo: {
          commentId: 'c3',
          authorHandle: 'alice',
          authorDisplayName: 'Alice',
          bodySnippet: 'c3',
        },
      },
    ]);
    expect(threads[1]!.replies).toEqual([]);

    const descendants = collectDescendantCommentIds(
      [
        mkComment('c1', null),
        mkComment('c2', 'c1'),
        mkComment('c3', 'c2'),
        mkComment('c5', null),
      ],
      'c1',
    );
    expect(Array.from(descendants)).toEqual(['c1', 'c2', 'c3']);
  });

  it('builds a LibraryBook snapshot from an ActivityPost', () => {
    const post: ActivityPost = {
      id: 'post-9',
      author: {
        id: 'u1',
        handle: 'alice',
        displayName: 'Alice',
        avatarUrl: null,
        bio: '',
        visibility: 'public',
        relationship: 'following',
        followsViewer: false,
      },
      type: 'reading_progress',
      libraryId: 'lib-1',
      libraryBookId: 'book-9',
      book: {
        title: 'Dune',
        authors: ['Frank Herbert'],
        coverUrl: null,
        isbn13: '9780441172719',
        pageCount: 496,
      },
      payload: {
        type: 'reading_progress',
        from: null,
        to: { unit: 'page', current: 214, total: 496 },
        deltaPages: 40,
        deltaPct: 8,
      },
      note: null,
      visibility: 'inherit',
      clientSessionKey: null,
      createdAt: '2026-12-30T10:00:00.000Z',
      updatedAt: '2026-12-30T10:00:00.000Z',
      reactions: [],
      commentCount: 0,
      topComment: null,
    };

    const book = buildBookFromPostSnapshot(post);
    expect(book.id).toBe('book-9');
    expect(book.title).toBe('Dune');
    expect(book.reading.status).toBe('reading');
    expect(book.reading.progress).toEqual({ unit: 'page', current: 214, total: 496 });
  });

  it('selects the top liked comment only when at least one comment has likes', () => {
    const mk = (
      id: string,
      likeCount: number,
      parentCommentId: string | null = null,
      createdAt = '2026-01-01T00:00:00.000Z',
    ): PostComment => ({
      id,
      postId: 'post-1',
      parentCommentId,
      author: {
        id: 'u1',
        handle: 'alice',
        displayName: 'Alice',
        avatarUrl: null,
      },
      body: id,
      createdAt,
      updatedAt: createdAt,
      likeCount,
      viewerLiked: false,
    });

    expect(selectTopLikedComment([mk('c1', 0), mk('c2', 0)])).toBeNull();
    expect(
      selectTopLikedComment([mk('c1', 1), mk('c2', 3)])?.id,
    ).toBe('c2');
    // Tie-break favors root comment over reply, then earlier createdAt
    expect(
      selectTopLikedComment([mk('r1', 2, 'c1'), mk('c2', 2, null)])?.id,
    ).toBe('c2');
  });
});
