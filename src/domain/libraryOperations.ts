import {
  BookNotFoundError,
  CannotDeleteDefaultCaseError,
  CaseNotFoundError,
  InvalidLibrarySnapshotError,
  InvalidNameError,
  ShelfNotFoundError,
  ShelfRequiredError,
} from './errors';
import {
  CURRENT_SCHEMA_VERSION,
  DEFAULT_UNORGANIZED_CASE_ID,
  DEFAULT_UNORGANIZED_CASE_NAME,
  type BookCase,
  type BookLocationSummary,
  type CatalogBook,
  type DeleteBookHandling,
  type InitialReadingInput,
  type Library,
  type LibraryBook,
  type LibraryBookFilter,
  type PlacementTarget,
  type ReadingProgress,
  type ReadingProgressInput,
  type ReadingState,
  type ReadingStats,
  type ReadingStatus,
  type Shelf,
  type ShelfPlacement,
} from './models';
import {
  applyReadingProgress,
  createDefaultReadingState,
  isReadingStatus,
  normalizeReadingProgress,
  transitionReadingStatus,
  validatePageCount,
} from './reading';

function requireNonEmptyName(value: string, entity: string): string {
  const trimmed = value.trim();
  if (trimmed.length === 0) {
    throw new InvalidNameError(entity);
  }
  return trimmed;
}

function findCaseOrThrow(library: Library, caseId: string): BookCase {
  const found = library.cases.find((c) => c.id === caseId);
  if (!found) {
    throw new CaseNotFoundError(caseId);
  }
  return found;
}

function findShelfOrThrow(bookCase: BookCase, shelfId: string): Shelf {
  const found = bookCase.shelves.find((s) => s.id === shelfId);
  if (!found) {
    throw new ShelfNotFoundError(bookCase.id, shelfId);
  }
  return found;
}

function findBookOrThrow(library: Library, bookId: string): LibraryBook {
  const found = library.books.find((b) => b.id === bookId);
  if (!found) {
    throw new BookNotFoundError(bookId);
  }
  return found;
}

export function createEmptyLibrary(params: {
  readonly id: string;
  readonly ownerId: string;
  readonly name: string;
  readonly now: string;
}): Library {
  const name = requireNonEmptyName(params.name, 'Library');
  return {
    id: params.id,
    ownerId: params.ownerId,
    name,
    cases: [],
    books: [],
    createdAt: params.now,
    updatedAt: params.now,
  };
}

export function renameLibrary(
  library: Library,
  params: { readonly name: string; readonly now: string },
): Library {
  const name = requireNonEmptyName(params.name, 'Library');
  return {
    ...library,
    name,
    updatedAt: params.now,
  };
}

export function resetLibrary(
  library: Library,
  params: { readonly now: string },
): Library {
  return {
    id: library.id,
    ownerId: library.ownerId,
    name: 'My Library',
    cases: [],
    books: [],
    createdAt: library.createdAt,
    updatedAt: params.now,
  };
}

export function getDefaultCaseName(library: Library): string {
  const trimmed = library.defaultCaseName?.trim();
  return trimmed && trimmed.length > 0 ? trimmed : DEFAULT_UNORGANIZED_CASE_NAME;
}

export function renameDefaultCase(
  library: Library,
  params: { readonly name: string; readonly now: string },
): Library {
  const name = requireNonEmptyName(params.name, 'Case');
  return {
    ...library,
    defaultCaseName: name,
    updatedAt: params.now,
  };
}

export function createCase(
  library: Library,
  params: {
    readonly id: string;
    readonly name: string;
    readonly initialShelfNames?: readonly string[];
    readonly shelfIds?: readonly string[];
    readonly now: string;
  },
): Library {
  const name = requireNonEmptyName(params.name, 'Case');
  const maxOrder = library.cases.reduce((max, c) => Math.max(max, c.order), 0);

  const initialNames = params.initialShelfNames ?? [];
  const shelfIds = params.shelfIds ?? [];
  const shelves: Shelf[] = initialNames.map((rawShelfName, index) => {
    const shelfName = requireNonEmptyName(rawShelfName, 'Shelf');
    const shelfId = shelfIds[index] ?? `${params.id}-shelf-${index + 1}`;
    return {
      id: shelfId,
      caseId: params.id,
      name: shelfName,
      order: index + 1,
    };
  });

  const newCase: BookCase = {
    id: params.id,
    name,
    order: maxOrder + 1,
    shelves,
  };

  return {
    ...library,
    cases: [...library.cases, newCase],
    updatedAt: params.now,
  };
}

export function renameCase(
  library: Library,
  params: { readonly caseId: string; readonly name: string; readonly now: string },
): Library {
  const name = requireNonEmptyName(params.name, 'Case');
  findCaseOrThrow(library, params.caseId);

  return {
    ...library,
    cases: library.cases.map((c) => (c.id === params.caseId ? { ...c, name } : c)),
    updatedAt: params.now,
  };
}

export function deleteCase(
  library: Library,
  params: {
    readonly caseId: string;
    readonly bookHandling: DeleteBookHandling;
    readonly now: string;
  },
): Library {
  if (params.caseId === DEFAULT_UNORGANIZED_CASE_ID) {
    throw new CannotDeleteDefaultCaseError();
  }
  findCaseOrThrow(library, params.caseId);

  const nextCases = library.cases.filter((c) => c.id !== params.caseId);
  const nextBooks =
    params.bookHandling === 'delete'
      ? library.books.filter((b) => b.placement?.caseId !== params.caseId)
      : library.books.map((b) =>
          b.placement?.caseId === params.caseId ? { ...b, placement: null } : b,
        );

  return {
    ...library,
    cases: nextCases,
    books: nextBooks,
    updatedAt: params.now,
  };
}

export function addShelf(
  library: Library,
  params: {
    readonly caseId: string;
    readonly shelfId: string;
    readonly name: string;
    readonly now: string;
  },
): Library {
  const name = requireNonEmptyName(params.name, 'Shelf');
  const targetCase = findCaseOrThrow(library, params.caseId);
  const isFirstShelf = targetCase.shelves.length === 0;
  const maxOrder = targetCase.shelves.reduce((max, s) => Math.max(max, s.order), 0);

  const newShelf: Shelf = {
    id: params.shelfId,
    caseId: params.caseId,
    name,
    order: maxOrder + 1,
  };

  const nextBooks = isFirstShelf
    ? library.books.map((b) =>
        b.placement?.caseId === params.caseId && b.placement.shelfId === null
          ? { ...b, placement: { ...b.placement, shelfId: params.shelfId } }
          : b,
      )
    : library.books;

  return {
    ...library,
    cases: library.cases.map((c) =>
      c.id === params.caseId ? { ...c, shelves: [...c.shelves, newShelf] } : c,
    ),
    books: nextBooks,
    updatedAt: params.now,
  };
}

export function renameShelf(
  library: Library,
  params: {
    readonly caseId: string;
    readonly shelfId: string;
    readonly name: string;
    readonly now: string;
  },
): Library {
  const name = requireNonEmptyName(params.name, 'Shelf');
  const targetCase = findCaseOrThrow(library, params.caseId);
  findShelfOrThrow(targetCase, params.shelfId);

  return {
    ...library,
    cases: library.cases.map((c) =>
      c.id === params.caseId
        ? {
            ...c,
            shelves: c.shelves.map((s) => (s.id === params.shelfId ? { ...s, name } : s)),
          }
        : c,
    ),
    updatedAt: params.now,
  };
}

export function deleteShelf(
  library: Library,
  params: {
    readonly caseId: string;
    readonly shelfId: string;
    readonly bookHandling: DeleteBookHandling;
    readonly now: string;
  },
): Library {
  const targetCase = findCaseOrThrow(library, params.caseId);
  findShelfOrThrow(targetCase, params.shelfId);
  const isLastShelf = targetCase.shelves.length === 1;

  const isOnTargetShelf = (b: LibraryBook) =>
    b.placement?.caseId === params.caseId && b.placement?.shelfId === params.shelfId;

  const nextCases = library.cases.map((c) =>
    c.id === params.caseId
      ? { ...c, shelves: c.shelves.filter((s) => s.id !== params.shelfId) }
      : c,
  );

  const nextBooks =
    params.bookHandling === 'delete'
      ? library.books.filter((b) => !isOnTargetShelf(b))
      : library.books.map((b) => {
          if (!isOnTargetShelf(b)) {
            return b;
          }
          if (isLastShelf && b.placement) {
            return {
              ...b,
              placement: {
                caseId: params.caseId,
                shelfId: null,
                position: b.placement.position,
              },
            };
          }
          return { ...b, placement: null };
        });

  return {
    ...library,
    cases: nextCases,
    books: nextBooks,
    updatedAt: params.now,
  };
}

export function nextShelfPosition(
  library: Library,
  caseId: string,
  shelfId: string | null,
): number {
  let maxPosition = 0;
  for (const book of library.books) {
    if (book.placement?.caseId === caseId && book.placement?.shelfId === shelfId) {
      if (book.placement.position > maxPosition) {
        maxPosition = book.placement.position;
      }
    }
  }
  return maxPosition + 1;
}

export function addBookToLibrary(
  library: Library,
  params: {
    readonly bookId: string;
    readonly catalogBook: CatalogBook;
    readonly target?: PlacementTarget;
    readonly initialReading?: InitialReadingInput;
    readonly now: string;
  },
): Library {
  const title = requireNonEmptyName(params.catalogBook.title, 'Book title');
  const pageCount = validatePageCount(params.catalogBook.pageCount);

  let placement: ShelfPlacement | null = null;
  if (params.target) {
    const targetCase = findCaseOrThrow(library, params.target.caseId);
    const targetShelfId = params.target.shelfId ?? null;
    if (targetCase.shelves.length > 0) {
      if (targetShelfId === null) {
        throw new ShelfRequiredError(targetCase.id);
      }
      findShelfOrThrow(targetCase, targetShelfId);
    } else if (targetShelfId !== null) {
      findShelfOrThrow(targetCase, targetShelfId);
    }
    placement = {
      caseId: params.target.caseId,
      shelfId: targetShelfId,
      position: nextShelfPosition(library, params.target.caseId, targetShelfId),
    };
  }

  let reading = createDefaultReadingState();
  if (params.initialReading?.status && params.initialReading.status !== 'unread') {
    reading = transitionReadingStatus(
      reading,
      params.initialReading.status,
      params.now,
      pageCount,
    );
  }
  if (params.initialReading?.progress !== undefined && params.initialReading.progress !== null) {
    reading = applyReadingProgress(reading, params.initialReading.progress, params.now, pageCount);
  }

  const newBook: LibraryBook = {
    id: params.bookId,
    isbn13: params.catalogBook.isbn13,
    isbn10: params.catalogBook.isbn10,
    title,
    authors: [...params.catalogBook.authors],
    coverUrl: params.catalogBook.coverUrl,
    publishedYear: params.catalogBook.publishedYear,
    pageCount,
    placement,
    reading,
    addedAt: params.now,
  };

  return {
    ...library,
    books: [...library.books, newBook],
    updatedAt: params.now,
  };
}

export function setBookReadingStatus(
  library: Library,
  params: {
    readonly bookId: string;
    readonly status: ReadingStatus;
    readonly now: string;
  },
): Library {
  const book = findBookOrThrow(library, params.bookId);
  const nextReading = transitionReadingStatus(
    book.reading,
    params.status,
    params.now,
    book.pageCount,
  );

  return {
    ...library,
    books: library.books.map((b) =>
      b.id === params.bookId ? { ...b, reading: nextReading } : b,
    ),
    updatedAt: params.now,
  };
}

export function updateBookReadingProgress(
  library: Library,
  params: {
    readonly bookId: string;
    readonly progress: ReadingProgressInput | null;
    readonly now: string;
  },
): Library {
  const book = findBookOrThrow(library, params.bookId);
  const nextReading = applyReadingProgress(
    book.reading,
    params.progress,
    params.now,
    book.pageCount,
  );

  return {
    ...library,
    books: library.books.map((b) =>
      b.id === params.bookId ? { ...b, reading: nextReading } : b,
    ),
    updatedAt: params.now,
  };
}

export function updateBookPageCount(
  library: Library,
  params: {
    readonly bookId: string;
    readonly pageCount: number | null;
    readonly now: string;
  },
): Library {
  findBookOrThrow(library, params.bookId);
  const validatedPageCount = validatePageCount(params.pageCount);

  return {
    ...library,
    books: library.books.map((b) =>
      b.id === params.bookId ? { ...b, pageCount: validatedPageCount } : b,
    ),
    updatedAt: params.now,
  };
}

export function placeBook(
  library: Library,
  params: {
    readonly bookId: string;
    readonly caseId: string;
    readonly shelfId?: string | null;
    readonly now: string;
  },
): Library {
  const book = findBookOrThrow(library, params.bookId);
  const targetCase = findCaseOrThrow(library, params.caseId);
  const targetShelfId = params.shelfId ?? null;
  if (targetCase.shelves.length > 0) {
    if (targetShelfId === null) {
      throw new ShelfRequiredError(targetCase.id);
    }
    findShelfOrThrow(targetCase, targetShelfId);
  } else if (targetShelfId !== null) {
    findShelfOrThrow(targetCase, targetShelfId);
  }

  if (book.placement?.caseId === params.caseId && book.placement?.shelfId === targetShelfId) {
    return library;
  }

  const position = nextShelfPosition(library, params.caseId, targetShelfId);
  const placement: ShelfPlacement = {
    caseId: params.caseId,
    shelfId: targetShelfId,
    position,
  };

  return {
    ...library,
    books: library.books.map((b) => (b.id === params.bookId ? { ...b, placement } : b)),
    updatedAt: params.now,
  };
}

export function unassignBook(
  library: Library,
  params: { readonly bookId: string; readonly now: string },
): Library {
  findBookOrThrow(library, params.bookId);

  return {
    ...library,
    books: library.books.map((b) => (b.id === params.bookId ? { ...b, placement: null } : b)),
    updatedAt: params.now,
  };
}

export function removeBook(
  library: Library,
  params: { readonly bookId: string; readonly now: string },
): Library {
  findBookOrThrow(library, params.bookId);

  return {
    ...library,
    books: library.books.filter((b) => b.id !== params.bookId),
    updatedAt: params.now,
  };
}

export function resolveBookLocation(library: Library, book: LibraryBook): BookLocationSummary {
  if (!book.placement) {
    return { book, location: null };
  }
  const targetCase = library.cases.find((c) => c.id === book.placement?.caseId);
  if (!targetCase) {
    return { book, location: null };
  }
  if (book.placement.shelfId === null) {
    if (targetCase.shelves.length > 0) {
      return { book, location: null };
    }
    return {
      book,
      location: {
        caseId: targetCase.id,
        caseName: targetCase.name,
        shelfId: null,
        shelfName: null,
        position: book.placement.position,
      },
    };
  }
  const targetShelf = targetCase.shelves.find((s) => s.id === book.placement?.shelfId);
  if (!targetShelf) {
    return { book, location: null };
  }
  return {
    book,
    location: {
      caseId: targetCase.id,
      caseName: targetCase.name,
      shelfId: targetShelf.id,
      shelfName: targetShelf.name,
      position: book.placement.position,
    },
  };
}

export function formatBookLocation(
  location: BookLocationSummary['location'],
  defaultCaseName: string,
  options?: { readonly includePosition?: boolean },
): string {
  if (!location) {
    return defaultCaseName;
  }
  const base = location.shelfName
    ? `${location.caseName} › ${location.shelfName}`
    : location.caseName;
  return options?.includePosition ? `${base} · #${location.position}` : base;
}

export function findDuplicateBooks(
  library: Library,
  criteria: {
    readonly isbn13?: string | null;
    readonly isbn10?: string | null;
    readonly title?: string;
    readonly authors?: readonly string[];
  },
): readonly BookLocationSummary[] {
  const isbn13 = criteria.isbn13?.trim() || null;
  const isbn10 = criteria.isbn10?.trim() || null;

  if (isbn13 || isbn10) {
    const matches = library.books.filter(
      (b) => (isbn13 !== null && b.isbn13 === isbn13) || (isbn10 !== null && b.isbn10 === isbn10),
    );
    return matches.map((b) => resolveBookLocation(library, b));
  }

  const normalizedTitle = criteria.title?.trim().toLowerCase() ?? '';
  if (!normalizedTitle) {
    return [];
  }
  const normalizedFirstAuthor = criteria.authors?.[0]?.trim().toLowerCase() ?? '';

  const matches = library.books.filter((b) => {
    const bookTitle = b.title.trim().toLowerCase();
    const bookFirstAuthor = b.authors[0]?.trim().toLowerCase() ?? '';
    return bookTitle === normalizedTitle && bookFirstAuthor === normalizedFirstAuthor;
  });

  return matches.map((b) => resolveBookLocation(library, b));
}

export function findMatchingBooksInLibrary(
  library: Library,
  criteria: {
    readonly isbn13?: string | null;
    readonly isbn10?: string | null;
    readonly title: string;
    readonly authors: readonly string[];
  },
): readonly BookLocationSummary[] {
  const isbn13 = criteria.isbn13?.trim() || null;
  const isbn10 = criteria.isbn10?.trim() || null;

  if (isbn13 || isbn10) {
    const isbnMatches = library.books.filter(
      (b) =>
        (isbn13 !== null && b.isbn13 === isbn13) ||
        (isbn10 !== null && b.isbn10 === isbn10),
    );
    if (isbnMatches.length > 0) {
      return isbnMatches.map((b) => resolveBookLocation(library, b));
    }
  }

  const normalizedTitle = criteria.title.trim().toLowerCase();
  if (!normalizedTitle) {
    return [];
  }
  const normalizedFirstAuthor = criteria.authors[0]?.trim().toLowerCase() ?? '';

  const fallbackMatches = library.books.filter((b) => {
    const bookTitle = b.title.trim().toLowerCase();
    if (bookTitle !== normalizedTitle) {
      return false;
    }
    const bookFirstAuthor = b.authors[0]?.trim().toLowerCase() ?? '';
    return (
      !normalizedFirstAuthor ||
      !bookFirstAuthor ||
      bookFirstAuthor === normalizedFirstAuthor
    );
  });

  return fallbackMatches.map((b) => resolveBookLocation(library, b));
}

function matchesBookQuery(book: LibraryBook, trimmedLowerQuery: string): boolean {
  const strippedIsbnQuery = trimmedLowerQuery.replace(/[-\s]/g, '');
  if (book.title.toLowerCase().includes(trimmedLowerQuery)) {
    return true;
  }
  if (book.authors.some((a) => a.toLowerCase().includes(trimmedLowerQuery))) {
    return true;
  }
  if (book.isbn13 && book.isbn13.toLowerCase().includes(strippedIsbnQuery)) {
    return true;
  }
  if (book.isbn10 && book.isbn10.toLowerCase().includes(strippedIsbnQuery)) {
    return true;
  }
  return false;
}

export function searchLibraryBooks(
  library: Library,
  query: string,
  options?: { readonly status?: ReadingStatus },
): readonly BookLocationSummary[] {
  const trimmed = query.trim().toLowerCase();
  if (!trimmed) {
    return [];
  }

  return library.books
    .filter((b) => {
      if (options?.status && b.reading.status !== options.status) {
        return false;
      }
      return matchesBookQuery(b, trimmed);
    })
    .map((b) => resolveBookLocation(library, b));
}

function getStatusSortKey(book: LibraryBook, status: ReadingStatus): string {
  if (status === 'reading') {
    return book.reading.updatedAt ?? book.reading.startedAt ?? book.addedAt;
  }
  if (status === 'read') {
    return book.reading.finishedAt ?? book.reading.updatedAt ?? book.addedAt;
  }
  if (status === 'dnf') {
    return book.reading.updatedAt ?? book.addedAt;
  }
  return book.addedAt;
}

export function getBooksByReadingStatus(
  library: Library,
  status: ReadingStatus,
): readonly BookLocationSummary[] {
  return library.books
    .filter((b) => b.reading.status === status)
    .sort((a, b) => getStatusSortKey(b, status).localeCompare(getStatusSortKey(a, status)))
    .map((b) => resolveBookLocation(library, b));
}

export function getReadingStats(library: Library): ReadingStats {
  let unread = 0;
  let reading = 0;
  let read = 0;
  let dnf = 0;

  for (const book of library.books) {
    switch (book.reading.status) {
      case 'unread':
        unread += 1;
        break;
      case 'reading':
        reading += 1;
        break;
      case 'read':
        read += 1;
        break;
      case 'dnf':
        dnf += 1;
        break;
    }
  }

  return {
    total: library.books.length,
    unread,
    reading,
    read,
    dnf,
  };
}

export function filterLibraryBooks(
  library: Library,
  filter: LibraryBookFilter,
): readonly BookLocationSummary[] {
  const trimmedQuery = filter.query?.trim().toLowerCase() ?? '';

  return library.books
    .filter((b) => {
      if (filter.status && b.reading.status !== filter.status) {
        return false;
      }
      if (filter.unorganizedOnly && b.placement !== null) {
        return false;
      }
      if (filter.caseId && b.placement?.caseId !== filter.caseId) {
        return false;
      }
      if (filter.shelfId !== undefined) {
        if (filter.shelfId === null) {
          if (b.placement === null || b.placement.shelfId !== null) {
            return false;
          }
        } else if (b.placement?.shelfId !== filter.shelfId) {
          return false;
        }
      }
      if (trimmedQuery && !matchesBookQuery(b, trimmedQuery)) {
        return false;
      }
      return true;
    })
    .map((b) => resolveBookLocation(library, b));
}

export function getBooksOnShelf(
  library: Library,
  caseId: string,
  shelfId: string | null,
): readonly LibraryBook[] {
  return library.books
    .filter((b) => b.placement?.caseId === caseId && b.placement?.shelfId === shelfId)
    .sort((a, b) => (a.placement?.position ?? 0) - (b.placement?.position ?? 0));
}

export function getDirectBooksInCase(
  library: Library,
  caseId: string,
): readonly LibraryBook[] {
  return getBooksOnShelf(library, caseId, null);
}

export function getUnorganizedBooks(library: Library): readonly LibraryBook[] {
  return library.books
    .filter((b) => b.placement === null)
    .sort((a, b) => b.addedAt.localeCompare(a.addedAt));
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function assertNonEmptyString(value: unknown, field: string): string {
  if (typeof value !== 'string' || value.trim().length === 0) {
    throw new InvalidLibrarySnapshotError(`${field} must be a non-empty string`);
  }
  return value;
}

function assertNullableString(value: unknown, field: string): string | null {
  if (value !== null && typeof value !== 'string') {
    throw new InvalidLibrarySnapshotError(`${field} must be a string or null`);
  }
  return value;
}

function assertNonNegativeInt(value: unknown, field: string): number {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 0) {
    throw new InvalidLibrarySnapshotError(`${field} must be a non-negative integer`);
  }
  return value;
}

function assertNullableNonEmptyString(value: unknown, field: string): string | null {
  if (value === null) {
    return null;
  }
  return assertNonEmptyString(value, field);
}

function validateSnapshotProgress(rawProgress: unknown, fieldPrefix: string): ReadingProgress | null {
  if (rawProgress === null) {
    return null;
  }
  if (!isRecord(rawProgress)) {
    throw new InvalidLibrarySnapshotError(`${fieldPrefix} must be an object or null`);
  }
  try {
    if (rawProgress.unit === 'percentage') {
      return normalizeReadingProgress({
        unit: 'percentage',
        value: rawProgress.value as number,
      });
    }
    if (rawProgress.unit === 'page') {
      if (rawProgress.total === undefined) {
        throw new InvalidLibrarySnapshotError(`${fieldPrefix}.total must be an integer or null`);
      }
      return normalizeReadingProgress({
        unit: 'page',
        current: rawProgress.current as number,
        total: rawProgress.total as number | null,
      });
    }
  } catch (error) {
    const reason = error instanceof Error ? error.message : 'Invalid reading progress';
    throw new InvalidLibrarySnapshotError(`${fieldPrefix}: ${reason}`);
  }
  throw new InvalidLibrarySnapshotError(`${fieldPrefix}.unit must be percentage or page`);
}

function validateSnapshotReading(rawReading: unknown, fieldPrefix: string): ReadingState {
  if (!isRecord(rawReading)) {
    throw new InvalidLibrarySnapshotError(`${fieldPrefix} must be an object`);
  }
  if (!isReadingStatus(rawReading.status)) {
    throw new InvalidLibrarySnapshotError(
      `${fieldPrefix}.status must be one of unread, reading, read, dnf`,
    );
  }
  const progress = validateSnapshotProgress(rawReading.progress, `${fieldPrefix}.progress`);
  const startedAt = assertNullableNonEmptyString(rawReading.startedAt, `${fieldPrefix}.startedAt`);
  const finishedAt = assertNullableNonEmptyString(
    rawReading.finishedAt,
    `${fieldPrefix}.finishedAt`,
  );
  const updatedAt = assertNullableNonEmptyString(rawReading.updatedAt, `${fieldPrefix}.updatedAt`);

  return {
    status: rawReading.status,
    progress,
    startedAt,
    finishedAt,
    updatedAt,
  };
}

/**
 * Validates a persisted library envelope (`{ schemaVersion: CURRENT_SCHEMA_VERSION, library }`)
 * and enforces all structural and referential integrity invariants.
 */
export function validateLibrarySnapshot(raw: unknown): Library {
  if (!isRecord(raw)) {
    throw new InvalidLibrarySnapshotError('Snapshot must be an object');
  }
  if (raw.schemaVersion !== CURRENT_SCHEMA_VERSION) {
    throw new InvalidLibrarySnapshotError('Unsupported or missing schemaVersion');
  }
  if (!isRecord(raw.library)) {
    throw new InvalidLibrarySnapshotError('Missing library object');
  }

  const lib = raw.library;
  const id = assertNonEmptyString(lib.id, 'library.id');
  const ownerId = assertNonEmptyString(lib.ownerId, 'library.ownerId');
  const name = assertNonEmptyString(lib.name, 'library.name');
  const defaultCaseName =
    lib.defaultCaseName !== undefined
      ? assertNonEmptyString(lib.defaultCaseName, 'library.defaultCaseName')
      : undefined;
  const createdAt = assertNonEmptyString(lib.createdAt, 'library.createdAt');
  const updatedAt = assertNonEmptyString(lib.updatedAt, 'library.updatedAt');

  if (!Array.isArray(lib.cases)) {
    throw new InvalidLibrarySnapshotError('library.cases must be an array');
  }
  if (!Array.isArray(lib.books)) {
    throw new InvalidLibrarySnapshotError('library.books must be an array');
  }

  const shelfIndex = new Map<string, Set<string>>();
  const cases: BookCase[] = lib.cases.map((rawCase, cIdx) => {
    if (!isRecord(rawCase)) {
      throw new InvalidLibrarySnapshotError(`cases[${cIdx}] must be an object`);
    }
    const caseId = assertNonEmptyString(rawCase.id, `cases[${cIdx}].id`);
    if (caseId === DEFAULT_UNORGANIZED_CASE_ID) {
      throw new InvalidLibrarySnapshotError(
        `Case id "${DEFAULT_UNORGANIZED_CASE_ID}" is reserved for the default bookcase`,
      );
    }
    if (shelfIndex.has(caseId)) {
      throw new InvalidLibrarySnapshotError(`Duplicate case id: ${caseId}`);
    }
    const caseName = assertNonEmptyString(rawCase.name, `cases[${cIdx}].name`);
    const order = assertNonNegativeInt(rawCase.order, `cases[${cIdx}].order`);

    if (!Array.isArray(rawCase.shelves)) {
      throw new InvalidLibrarySnapshotError(`cases[${cIdx}].shelves must be an array`);
    }

    const shelfIds = new Set<string>();
    const shelves: Shelf[] = rawCase.shelves.map((rawShelf, sIdx) => {
      if (!isRecord(rawShelf)) {
        throw new InvalidLibrarySnapshotError(`cases[${cIdx}].shelves[${sIdx}] must be an object`);
      }
      const shelfId = assertNonEmptyString(rawShelf.id, `cases[${cIdx}].shelves[${sIdx}].id`);
      if (shelfIds.has(shelfId)) {
        throw new InvalidLibrarySnapshotError(`Duplicate shelf id ${shelfId} in case ${caseId}`);
      }
      const shelfCaseId = assertNonEmptyString(
        rawShelf.caseId,
        `cases[${cIdx}].shelves[${sIdx}].caseId`,
      );
      if (shelfCaseId !== caseId) {
        throw new InvalidLibrarySnapshotError(
          `Shelf ${shelfId} caseId (${shelfCaseId}) does not match parent case (${caseId})`,
        );
      }
      const shelfName = assertNonEmptyString(
        rawShelf.name,
        `cases[${cIdx}].shelves[${sIdx}].name`,
      );
      const shelfOrder = assertNonNegativeInt(
        rawShelf.order,
        `cases[${cIdx}].shelves[${sIdx}].order`,
      );

      shelfIds.add(shelfId);
      return { id: shelfId, caseId: shelfCaseId, name: shelfName, order: shelfOrder };
    });

    shelfIndex.set(caseId, shelfIds);
    return { id: caseId, name: caseName, order, shelves };
  });

  const bookIds = new Set<string>();
  const books: LibraryBook[] = lib.books.map((rawBook, bIdx) => {
    if (!isRecord(rawBook)) {
      throw new InvalidLibrarySnapshotError(`books[${bIdx}] must be an object`);
    }
    const bookId = assertNonEmptyString(rawBook.id, `books[${bIdx}].id`);
    if (bookIds.has(bookId)) {
      throw new InvalidLibrarySnapshotError(`Duplicate book id: ${bookId}`);
    }
    bookIds.add(bookId);

    const title = assertNonEmptyString(rawBook.title, `books[${bIdx}].title`);
    const addedAt = assertNonEmptyString(rawBook.addedAt, `books[${bIdx}].addedAt`);
    const isbn13 = assertNullableString(rawBook.isbn13, `books[${bIdx}].isbn13`);
    const isbn10 = assertNullableString(rawBook.isbn10, `books[${bIdx}].isbn10`);
    const coverUrl = assertNullableString(rawBook.coverUrl, `books[${bIdx}].coverUrl`);

    let publishedYear: number | null = null;
    if (rawBook.publishedYear !== null) {
      if (typeof rawBook.publishedYear !== 'number' || !Number.isInteger(rawBook.publishedYear)) {
        throw new InvalidLibrarySnapshotError(
          `books[${bIdx}].publishedYear must be an integer or null`,
        );
      }
      publishedYear = rawBook.publishedYear;
    }

    let pageCount: number | null = null;
    if (rawBook.pageCount !== null) {
      if (
        typeof rawBook.pageCount !== 'number' ||
        !Number.isInteger(rawBook.pageCount) ||
        rawBook.pageCount < 1
      ) {
        throw new InvalidLibrarySnapshotError(
          `books[${bIdx}].pageCount must be a positive integer or null`,
        );
      }
      pageCount = rawBook.pageCount;
    }

    if (!Array.isArray(rawBook.authors) || rawBook.authors.some((a) => typeof a !== 'string')) {
      throw new InvalidLibrarySnapshotError(`books[${bIdx}].authors must be an array of strings`);
    }

    let placement: ShelfPlacement | null = null;
    if (rawBook.placement !== null) {
      if (!isRecord(rawBook.placement)) {
        throw new InvalidLibrarySnapshotError(`books[${bIdx}].placement must be an object or null`);
      }
      const pCaseId = assertNonEmptyString(
        rawBook.placement.caseId,
        `books[${bIdx}].placement.caseId`,
      );
      const pShelfId = assertNullableNonEmptyString(
        rawBook.placement.shelfId,
        `books[${bIdx}].placement.shelfId`,
      );
      const position = assertNonNegativeInt(
        rawBook.placement.position,
        `books[${bIdx}].placement.position`,
      );

      const shelvesInCase = shelfIndex.get(pCaseId);
      if (!shelvesInCase) {
        throw new InvalidLibrarySnapshotError(
          `books[${bIdx}].placement references non-existent case (${pCaseId})`,
        );
      }
      if (pShelfId === null) {
        if (shelvesInCase.size > 0) {
          throw new InvalidLibrarySnapshotError(
            `books[${bIdx}].placement must specify a shelf for shelved case (${pCaseId})`,
          );
        }
      } else if (!shelvesInCase.has(pShelfId)) {
        throw new InvalidLibrarySnapshotError(
          `books[${bIdx}].placement references non-existent shelf (${pCaseId}, ${pShelfId})`,
        );
      }
      placement = { caseId: pCaseId, shelfId: pShelfId, position };
    }

    const reading = validateSnapshotReading(rawBook.reading, `books[${bIdx}].reading`);

    return {
      id: bookId,
      isbn13,
      isbn10,
      title,
      authors: [...rawBook.authors],
      coverUrl,
      publishedYear,
      pageCount,
      placement,
      reading,
      addedAt,
    };
  });

  return {
    id,
    ownerId,
    name,
    ...(defaultCaseName !== undefined ? { defaultCaseName } : {}),
    cases,
    books,
    createdAt,
    updatedAt,
  };
}
