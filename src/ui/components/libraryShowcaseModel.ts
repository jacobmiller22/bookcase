import type { Library, LibraryBook } from '../../domain/models';

export type LibraryViewMode = 'cases' | 'showcase' | 'grid';

export const LIBRARY_VIEW_MODE_STORAGE_KEY = 'bookcase:library-view-mode:v1';

const VALID_VIEW_MODES: ReadonlySet<string> = new Set<LibraryViewMode>([
  'cases',
  'showcase',
  'grid',
]);

export function readStoredLibraryViewMode(): LibraryViewMode {
  try {
    if (typeof window === 'undefined' || !window.localStorage) {
      return 'cases';
    }
    const raw = window.localStorage.getItem(LIBRARY_VIEW_MODE_STORAGE_KEY);
    if (raw && VALID_VIEW_MODES.has(raw)) {
      return raw as LibraryViewMode;
    }
  } catch {
    // Ignore storage access errors in restricted environments.
  }
  return 'cases';
}

export function writeStoredLibraryViewMode(mode: LibraryViewMode): void {
  try {
    if (typeof window === 'undefined' || !window.localStorage) {
      return;
    }
    window.localStorage.setItem(LIBRARY_VIEW_MODE_STORAGE_KEY, mode);
  } catch {
    // Ignore storage write errors in restricted environments.
  }
}

export interface ShowcaseRow {
  readonly id: string;
  readonly title: string;
  readonly books: readonly LibraryBook[];
  readonly action?:
    | { readonly kind: 'case'; readonly caseId: string }
    | { readonly kind: 'unorganized' };
}

function compareIsoDesc(a: string, b: string): number {
  return b.localeCompare(a);
}

export function selectShowcaseFeaturedBook(
  books: readonly LibraryBook[],
): LibraryBook | null {
  if (books.length === 0) {
    return null;
  }

  const readingBooks = books.filter((b) => b.reading.status === 'reading');
  if (readingBooks.length > 0) {
    const sorted = [...readingBooks].sort((a, b) => {
      const timeA = a.reading.updatedAt ?? a.addedAt;
      const timeB = b.reading.updatedAt ?? b.addedAt;
      const cmp = compareIsoDesc(timeA, timeB);
      if (cmp !== 0) return cmp;
      if (a.coverUrl && !b.coverUrl) return -1;
      if (!a.coverUrl && b.coverUrl) return 1;
      return 0;
    });
    return sorted[0] ?? null;
  }

  const booksWithCover = books.filter((b) => b.coverUrl !== null);
  const pool = booksWithCover.length > 0 ? booksWithCover : books;
  const sorted = [...pool].sort((a, b) => compareIsoDesc(a.addedAt, b.addedAt));
  return sorted[0] ?? null;
}

export function buildShowcaseRows(
  library: Library,
  defaultCaseName: string,
): readonly ShowcaseRow[] {
  if (library.books.length === 0) {
    return [];
  }

  const rows: ShowcaseRow[] = [];

  const continueReading = library.books
    .filter((b) => b.reading.status === 'reading')
    .sort((a, b) =>
      compareIsoDesc(a.reading.updatedAt ?? a.addedAt, b.reading.updatedAt ?? b.addedAt),
    );
  if (continueReading.length > 0) {
    rows.push({
      id: 'continue-reading',
      title: 'Continue Reading',
      books: continueReading,
    });
  }

  const recentlyAdded = [...library.books]
    .sort((a, b) => compareIsoDesc(a.addedAt, b.addedAt))
    .slice(0, 15);
  if (recentlyAdded.length > 0) {
    rows.push({
      id: 'recently-added',
      title: 'Recently Added',
      books: recentlyAdded,
    });
  }

  const sortedCases = [...library.cases].sort((a, b) => a.order - b.order);
  for (const bookCase of sortedCases) {
    const shelfOrderMap = new Map<string, number>();
    for (const shelf of bookCase.shelves) {
      shelfOrderMap.set(shelf.id, shelf.order);
    }

    const caseBooks = library.books
      .filter((b) => b.placement?.caseId === bookCase.id)
      .sort((a, b) => {
        const shelfIdA = a.placement?.shelfId ?? null;
        const shelfIdB = b.placement?.shelfId ?? null;
        const orderA = shelfIdA !== null ? (shelfOrderMap.get(shelfIdA) ?? Number.MAX_SAFE_INTEGER) : -1;
        const orderB = shelfIdB !== null ? (shelfOrderMap.get(shelfIdB) ?? Number.MAX_SAFE_INTEGER) : -1;
        if (orderA !== orderB) {
          return orderA - orderB;
        }
        return (a.placement?.position ?? 0) - (b.placement?.position ?? 0);
      });

    if (caseBooks.length > 0) {
      rows.push({
        id: `case-${bookCase.id}`,
        title: bookCase.name,
        books: caseBooks,
        action: { kind: 'case', caseId: bookCase.id },
      });
    }
  }

  const unorganizedBooks = library.books
    .filter((b) => b.placement === null)
    .sort((a, b) => compareIsoDesc(a.addedAt, b.addedAt));
  if (unorganizedBooks.length > 0) {
    rows.push({
      id: 'unorganized',
      title: defaultCaseName,
      books: unorganizedBooks,
      action: { kind: 'unorganized' },
    });
  }

  const finishedBooks = library.books
    .filter((b) => b.reading.status === 'read')
    .sort((a, b) =>
      compareIsoDesc(
        a.reading.finishedAt ?? a.reading.updatedAt ?? a.addedAt,
        b.reading.finishedAt ?? b.reading.updatedAt ?? b.addedAt,
      ),
    );
  if (finishedBooks.length > 0) {
    rows.push({
      id: 'finished',
      title: 'Finished Reading',
      books: finishedBooks,
    });
  }

  return rows;
}
