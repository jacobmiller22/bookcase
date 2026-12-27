export const DEFAULT_UNORGANIZED_CASE_NAME = 'Unorganized';
export const DEFAULT_UNORGANIZED_CASE_ID = 'system:unorganized';

export interface Library {
  readonly id: string;
  readonly ownerId: string;
  readonly name: string;
  readonly defaultCaseName?: string;
  readonly cases: readonly BookCase[];
  readonly books: readonly LibraryBook[];
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface BookCase {
  readonly id: string;
  readonly name: string;
  readonly order: number;
  readonly shelves: readonly Shelf[];
}

export interface Shelf {
  readonly id: string;
  readonly caseId: string;
  readonly name: string;
  readonly order: number;
}

export interface ShelfPlacement {
  readonly caseId: string;
  readonly shelfId: string;
  /** Gap-tolerant physical order on the shelf (append-only in V0, ready for V1 ordering). */
  readonly position: number;
}

export interface LibraryBook {
  readonly id: string; // Unique per physical copy
  readonly isbn13: string | null;
  readonly isbn10: string | null;
  readonly title: string;
  readonly authors: readonly string[];
  readonly coverUrl: string | null;
  readonly publishedYear: number | null;
  readonly placement: ShelfPlacement | null; // null => Unorganized
  readonly addedAt: string;
}

export interface CatalogBook {
  readonly isbn13: string | null;
  readonly isbn10: string | null;
  readonly title: string;
  readonly authors: readonly string[];
  readonly coverUrl: string | null;
  readonly publishedYear: number | null;
  readonly source: 'open-library' | 'manual';
}

export type DeleteBookHandling = 'unassign' | 'delete';

export interface BookLocationSummary {
  readonly book: LibraryBook;
  readonly location: {
    readonly caseId: string;
    readonly caseName: string;
    readonly shelfId: string;
    readonly shelfName: string;
    readonly position: number;
  } | null; // null => Unorganized
}

export interface NormalizedIsbn {
  readonly isbn13: string;
  readonly isbn10: string | null;
}
