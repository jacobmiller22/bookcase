import { describe, expect, it } from 'vitest';
import type { LibraryBook, ReadingState } from '../models';
import {
  buildBookSnapshot,
  buildSessionCoalesceKey,
  deriveReadingActivityPost,
  formatActivityHeadline,
  isPostType,
  isPostVisibility,
  POST_NOTE_MAX_LENGTH,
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
});
