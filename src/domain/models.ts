export const DEFAULT_UNORGANIZED_CASE_NAME = 'Unorganized';
export const DEFAULT_UNORGANIZED_CASE_ID = 'system:unorganized';

export const CURRENT_SCHEMA_VERSION = 4;

export const READING_STATUSES = ['unread', 'reading', 'read', 'dnf'] as const;
export type ReadingStatus = (typeof READING_STATUSES)[number];

export const READING_PROGRESS_UNITS = ['percentage', 'chapter', 'page'] as const;
export type ReadingProgressUnit = (typeof READING_PROGRESS_UNITS)[number];

export type ReadingProgress =
  | { readonly unit: 'percentage'; readonly value: number }
  | { readonly unit: 'chapter'; readonly current: number; readonly total: number | null }
  | { readonly unit: 'page'; readonly current: number; readonly total: number | null };

export type ReadingProgressInput =
  | { readonly unit: 'percentage'; readonly value: number }
  | { readonly unit: 'chapter'; readonly current: number; readonly total?: number | null }
  | { readonly unit: 'page'; readonly current: number; readonly total?: number | null };

export interface ReadingState {
  readonly status: ReadingStatus;
  readonly progress: ReadingProgress | null;
  readonly startedAt: string | null;
  readonly finishedAt: string | null;
  readonly updatedAt: string | null;
}

export interface InitialReadingInput {
  readonly status?: ReadingStatus;
  readonly progress?: ReadingProgressInput | null;
}

export interface ReadingStats {
  readonly total: number;
  readonly unread: number;
  readonly reading: number;
  readonly read: number;
  readonly dnf: number;
}

export interface LibraryBookFilter {
  readonly query?: string;
  readonly status?: ReadingStatus;
  readonly caseId?: string;
  readonly shelfId?: string | null;
  readonly unorganizedOnly?: boolean;
}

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

export interface ShelflessBookCase extends BookCase {
  readonly shelves: readonly [];
}

export interface ShelvedBookCase extends BookCase {
  readonly shelves: readonly [Shelf, ...Shelf[]];
}

export function isShelvedBookCase(bookCase: BookCase): bookCase is ShelvedBookCase {
  return bookCase.shelves.length > 0;
}

export interface Shelf {
  readonly id: string;
  readonly caseId: string;
  readonly name: string;
  readonly order: number;
}

export interface ShelfPlacement {
  readonly caseId: string;
  readonly shelfId: string | null;
  /** Gap-tolerant physical order on the shelf or directly in the bookcase (append-only in V0, ready for V1 ordering). */
  readonly position: number;
}

export interface PlacementTarget {
  readonly caseId: string;
  readonly shelfId?: string | null;
}

export interface LibraryBook {
  readonly id: string; // Unique per physical copy
  readonly isbn13: string | null;
  readonly isbn10: string | null;
  readonly title: string;
  readonly authors: readonly string[];
  readonly coverUrl: string | null;
  readonly publishedYear: number | null;
  readonly pageCount: number | null;
  readonly placement: ShelfPlacement | null; // null => Unorganized
  readonly reading: ReadingState;
  readonly addedAt: string;
}

export interface CatalogBook {
  readonly isbn13: string | null;
  readonly isbn10: string | null;
  readonly title: string;
  readonly authors: readonly string[];
  readonly coverUrl: string | null;
  readonly publishedYear: number | null;
  readonly pageCount: number | null;
  readonly source: 'open-library' | 'manual';
}

export type DeleteBookHandling = 'unassign' | 'delete';

export interface BookLocationSummary {
  readonly book: LibraryBook;
  readonly location: {
    readonly caseId: string;
    readonly caseName: string;
    readonly shelfId: string | null;
    readonly shelfName: string | null;
    readonly position: number;
  } | null; // null => Unorganized
}

export interface NormalizedIsbn {
  readonly isbn13: string;
  readonly isbn10: string | null;
}
