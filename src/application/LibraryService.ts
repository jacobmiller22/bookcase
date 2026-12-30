import { InvalidIsbnError, InvalidNameError } from '../domain/errors';
import { normalizeIsbn } from '../domain/isbn';
import {
  addBookToLibrary,
  addShelf,
  createCase,
  createEmptyLibrary,
  deleteCase,
  deleteShelf,
  filterLibraryBooks,
  findDuplicateBooks,
  getBooksByReadingStatus,
  getBooksOnShelf,
  getDefaultCaseName,
  getDirectBooksInCase,
  getReadingStats,
  getUnorganizedBooks,
  placeBook,
  removeBook,
  renameCase,
  renameDefaultCase,
  renameLibrary,
  renameShelf,
  resetLibrary,
  resolveBookLocation,
  searchLibraryBooks,
  setBookReadingStatus,
  unassignBook,
  updateBookPageCount,
  updateBookReadingProgress,
} from '../domain/libraryOperations';
import type {
  BookLocationSummary,
  CatalogBook,
  DeleteBookHandling,
  InitialReadingInput,
  Library,
  LibraryBook,
  LibraryBookFilter,
  PlacementTarget,
  ReadingProgressInput,
  ReadingStats,
  ReadingStatus,
} from '../domain/models';
import { createPreviewSeedLibrary } from '../domain/previewSeed';
import { validatePageCount } from '../domain/reading';
import type { BookCatalogPort } from '../ports/BookCatalogPort';
import type { LibraryRepositoryPort } from '../ports/LibraryRepositoryPort';
import type { ClockPort, IdGeneratorPort } from '../ports/SystemPorts';

export const DEFAULT_OWNER_ID = 'local-user';

export type LookupIsbnResult =
  | { readonly status: 'invalid_isbn'; readonly rawCode: string }
  | {
      readonly status: 'found';
      readonly catalogBook: CatalogBook;
      readonly existingMatches: readonly BookLocationSummary[];
    }
  | {
      readonly status: 'not_found';
      readonly isbn13: string;
      readonly isbn10: string | null;
    }
  | {
      readonly status: 'offline_or_error';
      readonly isbn13: string;
      readonly isbn10: string | null;
      readonly message: string;
    };

export type ScanIsbnResult =
  | { readonly status: 'invalid_isbn'; readonly rawCode: string }
  | {
      readonly status: 'duplicate';
      readonly matches: readonly BookLocationSummary[];
      readonly isbn13: string;
      readonly isbn10: string | null;
    }
  | { readonly status: 'ingested'; readonly book: LibraryBook }
  | {
      readonly status: 'needs_manual_entry';
      readonly isbn13: string;
      readonly isbn10: string | null;
      readonly reason: 'not_found' | 'offline_or_error';
      readonly message?: string;
    };

export type IngestResult =
  | {
      readonly status: 'duplicate';
      readonly matches: readonly BookLocationSummary[];
      readonly catalogBook: CatalogBook;
    }
  | { readonly status: 'ingested'; readonly book: LibraryBook };

export interface CatalogSearchItem {
  readonly catalogBook: CatalogBook;
  readonly existingMatches: readonly BookLocationSummary[];
}

export type LibraryMutationSource = 'local' | 'remote' | 'switch';

export interface LibraryMutationEvent {
  readonly prev: Library;
  readonly next: Library;
  readonly source: LibraryMutationSource;
}

export interface LibraryServiceDeps {
  readonly repository: LibraryRepositoryPort;
  readonly catalog: BookCatalogPort;
  readonly clock: ClockPort;
  readonly idGenerator: IdGeneratorPort;
  readonly ownerId?: string;
  readonly createInitialLibrary?: (params: {
    readonly id: string;
    readonly ownerId: string;
    readonly now: string;
  }) => Library;
}

export class LibraryService {
  private readonly repository: LibraryRepositoryPort;
  private readonly catalog: BookCatalogPort;
  private readonly clock: ClockPort;
  private readonly idGenerator: IdGeneratorPort;
  private readonly listeners = new Set<(library: Library) => void>();
  private readonly mutationListeners = new Set<
    (event: LibraryMutationEvent) => void
  >();
  private library: Library;

  constructor(deps: LibraryServiceDeps) {
    this.repository = deps.repository;
    this.catalog = deps.catalog;
    this.clock = deps.clock;
    this.idGenerator = deps.idGenerator;

    const ownerId = deps.ownerId ?? DEFAULT_OWNER_ID;
    const loaded = this.repository.load(ownerId);
    if (loaded) {
      this.library = loaded;
    } else {
      const initialParams = {
        id: this.idGenerator.nextId(),
        ownerId,
        now: this.clock.nowIso(),
      };
      this.library = deps.createInitialLibrary
        ? deps.createInitialLibrary(initialParams)
        : createEmptyLibrary({
            ...initialParams,
            name: 'My Library',
          });
      this.repository.save(this.library);
    }
  }

  private commit(
    next: Library,
    source: LibraryMutationSource = 'local',
  ): Library {
    const prev = this.library;
    this.repository.save(next);
    this.library = next;
    for (const listener of this.listeners) {
      listener(next);
    }
    const event: LibraryMutationEvent = { prev, next, source };
    for (const listener of this.mutationListeners) {
      listener(event);
    }
    return next;
  }

  getLibrary(): Library {
    return this.library;
  }

  subscribe(listener: (library: Library) => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  subscribeMutations(
    listener: (event: LibraryMutationEvent) => void,
  ): () => void {
    this.mutationListeners.add(listener);
    return () => {
      this.mutationListeners.delete(listener);
    };
  }

  replaceLibrary(
    next: Library,
    source: LibraryMutationSource = 'remote',
  ): Library {
    return this.commit(next, source);
  }

  loadStoredLibrary(ownerId: string): Library | null {
    return this.repository.load(ownerId);
  }

  getBookLocation(bookId: string): BookLocationSummary | null {
    const book = this.library.books.find((b) => b.id === bookId);
    if (!book) {
      return null;
    }
    return resolveBookLocation(this.library, book);
  }

  getBooksOnShelf(caseId: string, shelfId: string | null): readonly LibraryBook[] {
    return getBooksOnShelf(this.library, caseId, shelfId);
  }

  getDirectBooksInCase(caseId: string): readonly LibraryBook[] {
    return getDirectBooksInCase(this.library, caseId);
  }

  getUnorganizedBooks(): readonly LibraryBook[] {
    return getUnorganizedBooks(this.library);
  }

  getDefaultCaseName(): string {
    return getDefaultCaseName(this.library);
  }

  renameDefaultCase(name: string): Library {
    return this.commit(
      renameDefaultCase(this.library, {
        name,
        now: this.clock.nowIso(),
      }),
    );
  }

  getBooksByReadingStatus(status: ReadingStatus): readonly BookLocationSummary[] {
    return getBooksByReadingStatus(this.library, status);
  }

  getReadingStats(): ReadingStats {
    return getReadingStats(this.library);
  }

  filterBooks(filter: LibraryBookFilter): readonly BookLocationSummary[] {
    return filterLibraryBooks(this.library, filter);
  }

  renameLibrary(name: string): Library {
    return this.commit(
      renameLibrary(this.library, {
        name,
        now: this.clock.nowIso(),
      }),
    );
  }

  resetLibrary(): Library {
    return this.commit(
      resetLibrary(this.library, {
        now: this.clock.nowIso(),
      }),
    );
  }

  seedPreviewLibrary(): Library {
    return this.commit(
      createPreviewSeedLibrary({
        id: this.library.id,
        ownerId: this.library.ownerId,
        now: this.clock.nowIso(),
      }),
    );
  }

  createCase(name: string, initialShelfNames?: readonly string[]): Library {
    const caseId = this.idGenerator.nextId();
    const shelfIds = initialShelfNames?.map(() => this.idGenerator.nextId());
    return this.commit(
      createCase(this.library, {
        id: caseId,
        name,
        initialShelfNames,
        shelfIds,
        now: this.clock.nowIso(),
      }),
    );
  }

  renameCase(caseId: string, name: string): Library {
    return this.commit(
      renameCase(this.library, {
        caseId,
        name,
        now: this.clock.nowIso(),
      }),
    );
  }

  deleteCase(caseId: string, bookHandling: DeleteBookHandling): Library {
    return this.commit(
      deleteCase(this.library, {
        caseId,
        bookHandling,
        now: this.clock.nowIso(),
      }),
    );
  }

  addShelf(caseId: string, name: string): Library {
    return this.commit(
      addShelf(this.library, {
        caseId,
        shelfId: this.idGenerator.nextId(),
        name,
        now: this.clock.nowIso(),
      }),
    );
  }

  renameShelf(caseId: string, shelfId: string, name: string): Library {
    return this.commit(
      renameShelf(this.library, {
        caseId,
        shelfId,
        name,
        now: this.clock.nowIso(),
      }),
    );
  }

  deleteShelf(caseId: string, shelfId: string, bookHandling: DeleteBookHandling): Library {
    return this.commit(
      deleteShelf(this.library, {
        caseId,
        shelfId,
        bookHandling,
        now: this.clock.nowIso(),
      }),
    );
  }

  findDuplicateMatches(criteria: {
    readonly isbn13?: string | null;
    readonly isbn10?: string | null;
    readonly title?: string;
    readonly authors?: readonly string[];
  }): readonly BookLocationSummary[] {
    return findDuplicateBooks(this.library, criteria);
  }

  async lookupIsbn(rawCode: string): Promise<LookupIsbnResult> {
    const normalized = normalizeIsbn(rawCode);
    if (!normalized) {
      return { status: 'invalid_isbn', rawCode };
    }

    const existingMatches = findDuplicateBooks(this.library, {
      isbn13: normalized.isbn13,
      isbn10: normalized.isbn10,
    });

    const lookup = await this.catalog.lookupByIsbn(normalized.isbn13);
    if (lookup.status === 'found') {
      const catalogBook: CatalogBook = {
        ...lookup.book,
        isbn13: lookup.book.isbn13 ?? normalized.isbn13,
        isbn10: lookup.book.isbn10 ?? normalized.isbn10,
      };
      return {
        status: 'found',
        catalogBook,
        existingMatches,
      };
    }

    if (existingMatches.length > 0) {
      const firstExisting = existingMatches[0]!.book;
      const catalogBook: CatalogBook = {
        isbn13: firstExisting.isbn13 ?? normalized.isbn13,
        isbn10: firstExisting.isbn10 ?? normalized.isbn10,
        title: firstExisting.title,
        authors: firstExisting.authors,
        coverUrl: firstExisting.coverUrl,
        publishedYear: firstExisting.publishedYear,
        pageCount: firstExisting.pageCount,
        source: 'open-library',
      };
      return {
        status: 'found',
        catalogBook,
        existingMatches,
      };
    }

    if (lookup.status === 'not_found') {
      return {
        status: 'not_found',
        isbn13: normalized.isbn13,
        isbn10: normalized.isbn10,
      };
    }

    return {
      status: 'offline_or_error',
      isbn13: normalized.isbn13,
      isbn10: normalized.isbn10,
      message: lookup.message,
    };
  }

  async scanIsbn(
    rawCode: string,
    options?: { readonly allowDuplicate?: boolean },
  ): Promise<ScanIsbnResult> {
    const normalized = normalizeIsbn(rawCode);
    if (!normalized) {
      return { status: 'invalid_isbn', rawCode };
    }

    if (!options?.allowDuplicate) {
      const matches = findDuplicateBooks(this.library, {
        isbn13: normalized.isbn13,
        isbn10: normalized.isbn10,
      });
      if (matches.length > 0) {
        return {
          status: 'duplicate',
          matches,
          isbn13: normalized.isbn13,
          isbn10: normalized.isbn10,
        };
      }
    }

    const lookup = await this.catalog.lookupByIsbn(normalized.isbn13);
    if (lookup.status === 'found') {
      const catalogBook: CatalogBook = {
        ...lookup.book,
        isbn13: lookup.book.isbn13 ?? normalized.isbn13,
        isbn10: lookup.book.isbn10 ?? normalized.isbn10,
      };
      const bookId = this.idGenerator.nextId();
      const next = addBookToLibrary(this.library, {
        bookId,
        catalogBook,
        now: this.clock.nowIso(),
      });
      this.commit(next);
      const book = next.books.find((b) => b.id === bookId)!;
      return { status: 'ingested', book };
    }

    if (lookup.status === 'not_found') {
      return {
        status: 'needs_manual_entry',
        isbn13: normalized.isbn13,
        isbn10: normalized.isbn10,
        reason: 'not_found',
      };
    }

    return {
      status: 'needs_manual_entry',
      isbn13: normalized.isbn13,
      isbn10: normalized.isbn10,
      reason: 'offline_or_error',
      message: lookup.message,
    };
  }

  ingestCatalogBook(
    catalogBook: CatalogBook,
    options?: {
      readonly target?: PlacementTarget;
      readonly allowDuplicate?: boolean;
      readonly initialReading?: InitialReadingInput;
    },
  ): IngestResult {
    if (!options?.allowDuplicate) {
      const matches = findDuplicateBooks(this.library, {
        isbn13: catalogBook.isbn13,
        isbn10: catalogBook.isbn10,
        title: catalogBook.title,
        authors: catalogBook.authors,
      });
      if (matches.length > 0) {
        return {
          status: 'duplicate',
          matches,
          catalogBook,
        };
      }
    }

    const bookId = this.idGenerator.nextId();
    const next = addBookToLibrary(this.library, {
      bookId,
      catalogBook,
      target: options?.target,
      initialReading: options?.initialReading,
      now: this.clock.nowIso(),
    });
    this.commit(next);
    const book = next.books.find((b) => b.id === bookId)!;
    return { status: 'ingested', book };
  }

  ingestManualBook(
    input: {
      readonly title: string;
      readonly authors: readonly string[];
      readonly isbn?: string;
      readonly publishedYear?: number | null;
      readonly pageCount?: number | null;
    },
    options?: {
      readonly target?: PlacementTarget;
      readonly allowDuplicate?: boolean;
      readonly initialReading?: InitialReadingInput;
    },
  ): IngestResult {
    const trimmedTitle = input.title.trim();
    if (trimmedTitle.length === 0) {
      throw new InvalidNameError('Book title');
    }

    let isbn13: string | null = null;
    let isbn10: string | null = null;
    if (input.isbn && input.isbn.trim().length > 0) {
      const normalized = normalizeIsbn(input.isbn);
      if (!normalized) {
        throw new InvalidIsbnError(input.isbn);
      }
      isbn13 = normalized.isbn13;
      isbn10 = normalized.isbn10;
    }

    const pageCount = validatePageCount(input.pageCount ?? null);

    const catalogBook: CatalogBook = {
      isbn13,
      isbn10,
      title: trimmedTitle,
      authors: input.authors.map((a) => a.trim()).filter((a) => a.length > 0),
      coverUrl: null,
      publishedYear: input.publishedYear ?? null,
      pageCount,
      source: 'manual',
    };

    return this.ingestCatalogBook(catalogBook, options);
  }

  placeBook(bookId: string, caseId: string, shelfId: string | null = null): Library {
    return this.commit(
      placeBook(this.library, {
        bookId,
        caseId,
        shelfId,
        now: this.clock.nowIso(),
      }),
    );
  }

  unassignBook(bookId: string): Library {
    return this.commit(
      unassignBook(this.library, {
        bookId,
        now: this.clock.nowIso(),
      }),
    );
  }

  removeBook(bookId: string): Library {
    return this.commit(
      removeBook(this.library, {
        bookId,
        now: this.clock.nowIso(),
      }),
    );
  }

  setReadingStatus(bookId: string, status: ReadingStatus): Library {
    return this.commit(
      setBookReadingStatus(this.library, {
        bookId,
        status,
        now: this.clock.nowIso(),
      }),
    );
  }

  updateReadingProgress(bookId: string, progress: ReadingProgressInput | null): Library {
    return this.commit(
      updateBookReadingProgress(this.library, {
        bookId,
        progress,
        now: this.clock.nowIso(),
      }),
    );
  }

  updateBookPageCount(bookId: string, pageCount: number | null): Library {
    return this.commit(
      updateBookPageCount(this.library, {
        bookId,
        pageCount,
        now: this.clock.nowIso(),
      }),
    );
  }

  searchLocal(
    query: string,
    options?: { readonly status?: ReadingStatus },
  ): readonly BookLocationSummary[] {
    return searchLibraryBooks(this.library, query, options);
  }

  async searchCatalog(
    query: string,
    signal?: AbortSignal,
  ): Promise<
    | { readonly status: 'ok'; readonly items: readonly CatalogSearchItem[] }
    | { readonly status: 'offline_or_error'; readonly message: string }
  > {
    const trimmed = query.trim();
    if (!trimmed) {
      return { status: 'ok', items: [] };
    }

    const result = await this.catalog.searchByTitle(trimmed, signal);
    if (result.status === 'offline_or_error') {
      return result;
    }

    const items: CatalogSearchItem[] = result.books.map((catalogBook) => ({
      catalogBook,
      existingMatches: findDuplicateBooks(this.library, {
        isbn13: catalogBook.isbn13,
        isbn10: catalogBook.isbn10,
        title: catalogBook.title,
        authors: catalogBook.authors,
      }),
    }));

    return { status: 'ok', items };
  }

  exportBackupJson(): string {
    return this.repository.exportJson(this.library);
  }

  importBackupJson(json: string): Library {
    const imported = this.repository.parseImportJson(json);
    return this.commit(imported);
  }
}
