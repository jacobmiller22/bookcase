import { describe, expect, it } from 'vitest';
import type { Library, LibraryBook } from '../../../domain/models';
import {
  buildBookcaseCabinets,
  pickDefaultCabinetId,
} from '../libraryShelfModel';

function makeBook(
  overrides: Partial<LibraryBook> & { id: string; title: string },
): LibraryBook {
  return {
    id: overrides.id,
    isbn13: overrides.isbn13 ?? null,
    isbn10: overrides.isbn10 ?? null,
    title: overrides.title,
    authors: overrides.authors ?? ['Author One'],
    coverUrl: overrides.coverUrl ?? null,
    publishedYear: overrides.publishedYear ?? 2024,
    pageCount: overrides.pageCount ?? 300,
    placement: overrides.placement ?? null,
    reading: overrides.reading ?? {
      status: 'unread',
      progress: null,
      startedAt: null,
      finishedAt: null,
      updatedAt: null,
    },
    addedAt: overrides.addedAt ?? '2026-01-01T00:00:00.000Z',
  };
}

function makeLibrary(partial: Partial<Library> = {}): Library {
  return {
    id: 'lib-1',
    ownerId: 'local-user',
    name: 'My Library',
    cases: partial.cases ?? [],
    books: partial.books ?? [],
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  };
}

describe('buildBookcaseCabinets', () => {
  it('returns an empty list when library has no cases and no books', () => {
    const library = makeLibrary({ cases: [], books: [] });
    expect(buildBookcaseCabinets(library, 'Unorganized')).toEqual([]);
    expect(pickDefaultCabinetId([])).toBeNull();
  });

  it('preserves all shelves in order (including empty shelves) and sorts books by position', () => {
    const b1 = makeBook({
      id: 'b1',
      title: 'Second on Top',
      placement: { caseId: 'c1', shelfId: 's1', position: 2 },
    });
    const b2 = makeBook({
      id: 'b2',
      title: 'First on Top',
      placement: { caseId: 'c1', shelfId: 's1', position: 1 },
    });

    const library = makeLibrary({
      cases: [
        {
          id: 'c1',
          name: 'Living Room',
          order: 1,
          shelves: [
            { id: 's1', caseId: 'c1', name: 'Top Shelf', order: 1 },
            { id: 's2', caseId: 'c1', name: 'Bottom Shelf', order: 2 },
          ],
        },
      ],
      books: [b1, b2],
    });

    const cabinets = buildBookcaseCabinets(library, 'Unorganized');
    expect(cabinets).toHaveLength(1);
    expect(cabinets[0]?.id).toBe('case-c1');
    expect(cabinets[0]?.subtitle).toBe('2 shelves · 2 books');
    expect(cabinets[0]?.rows.map((r) => r.name)).toEqual([
      'Top Shelf',
      'Bottom Shelf',
    ]);
    expect(cabinets[0]?.rows[0]?.books.map((b) => b.id)).toEqual(['b2', 'b1']);
    expect(cabinets[0]?.rows[1]?.books).toEqual([]);
  });

  it('represents shelfless cases and unorganized books and picks first populated cabinet', () => {
    const directBook = makeBook({
      id: 'b-direct',
      title: 'Nightstand Book',
      placement: { caseId: 'c2', shelfId: null, position: 1 },
    });
    const unorgOlder = makeBook({
      id: 'b-unorg-1',
      title: 'Unorganized Older',
      placement: null,
      addedAt: '2026-01-01T00:00:00.000Z',
    });
    const unorgNewer = makeBook({
      id: 'b-unorg-2',
      title: 'Unorganized Newer',
      placement: null,
      addedAt: '2026-01-05T00:00:00.000Z',
    });

    const library = makeLibrary({
      cases: [
        { id: 'c1', name: 'Empty Case', order: 1, shelves: [] },
        { id: 'c2', name: 'Nightstand', order: 2, shelves: [] },
      ],
      books: [unorgOlder, directBook, unorgNewer],
    });

    const cabinets = buildBookcaseCabinets(library, 'Inbox');
    expect(cabinets.map((c) => c.id)).toEqual([
      'case-c1',
      'case-c2',
      'unorganized',
    ]);
    expect(cabinets[1]?.subtitle).toBe('Shelfless · 1 book');
    expect(cabinets[1]?.rows[0]?.books.map((b) => b.id)).toEqual(['b-direct']);
    expect(cabinets[2]?.name).toBe('Inbox');
    expect(cabinets[2]?.rows[0]?.books.map((b) => b.id)).toEqual([
      'b-unorg-2',
      'b-unorg-1',
    ]);
    expect(pickDefaultCabinetId(cabinets)).toBe('case-c2');
  });
});
