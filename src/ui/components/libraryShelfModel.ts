import type { Library, LibraryBook } from '../../domain/models';

export interface BookcaseShelfRow {
  readonly id: string;
  readonly caseId: string | null;
  readonly shelfId: string | null;
  readonly name: string;
  readonly books: readonly LibraryBook[];
}

export interface BookcaseCabinetModel {
  readonly id: string;
  readonly kind: 'case' | 'unorganized';
  readonly caseId: string | null;
  readonly name: string;
  readonly subtitle: string;
  readonly totalBooks: number;
  readonly rows: readonly BookcaseShelfRow[];
}

function compareIsoDesc(a: string, b: string): number {
  return b.localeCompare(a);
}

/**
 * Builds a faithful BookCase → Shelf → Book cabinet model for the Dark Academia
 * interactive bookcase view. Every physical bookcase (and every shelf inside it)
 * is represented in order, followed by Unorganized if any unassigned books exist.
 */
export function buildBookcaseCabinets(
  library: Library,
  defaultCaseName: string,
): readonly BookcaseCabinetModel[] {
  const cabinets: BookcaseCabinetModel[] = [];
  const sortedCases = [...library.cases].sort((a, b) => a.order - b.order);

  for (const bookCase of sortedCases) {
    const sortedShelves = [...bookCase.shelves].sort((a, b) => a.order - b.order);

    if (sortedShelves.length > 0) {
      const rows: BookcaseShelfRow[] = sortedShelves.map((shelf) => {
        const shelfBooks = library.books
          .filter(
            (b) =>
              b.placement?.caseId === bookCase.id &&
              b.placement?.shelfId === shelf.id,
          )
          .sort(
            (a, b) => (a.placement?.position ?? 0) - (b.placement?.position ?? 0),
          );

        return {
          id: `shelf-${bookCase.id}-${shelf.id}`,
          caseId: bookCase.id,
          shelfId: shelf.id,
          name: shelf.name,
          books: shelfBooks,
        };
      });

      const totalBooks = rows.reduce((sum, r) => sum + r.books.length, 0);
      cabinets.push({
        id: `case-${bookCase.id}`,
        kind: 'case',
        caseId: bookCase.id,
        name: bookCase.name,
        subtitle: `${sortedShelves.length} ${sortedShelves.length === 1 ? 'shelf' : 'shelves'} · ${totalBooks} ${totalBooks === 1 ? 'book' : 'books'}`,
        totalBooks,
        rows,
      });
    } else {
      const directBooks = library.books
        .filter(
          (b) =>
            b.placement?.caseId === bookCase.id && b.placement?.shelfId === null,
        )
        .sort(
          (a, b) => (a.placement?.position ?? 0) - (b.placement?.position ?? 0),
        );

      cabinets.push({
        id: `case-${bookCase.id}`,
        kind: 'case',
        caseId: bookCase.id,
        name: bookCase.name,
        subtitle: `Shelfless · ${directBooks.length} ${directBooks.length === 1 ? 'book' : 'books'}`,
        totalBooks: directBooks.length,
        rows: [
          {
            id: `direct-${bookCase.id}`,
            caseId: bookCase.id,
            shelfId: null,
            name: bookCase.name,
            books: directBooks,
          },
        ],
      });
    }
  }

  const unorganizedBooks = library.books
    .filter((b) => b.placement === null)
    .sort((a, b) => compareIsoDesc(a.addedAt, b.addedAt));

  if (unorganizedBooks.length > 0) {
    cabinets.push({
      id: 'unorganized',
      kind: 'unorganized',
      caseId: null,
      name: defaultCaseName,
      subtitle: `Default · ${unorganizedBooks.length} ${unorganizedBooks.length === 1 ? 'book' : 'books'}`,
      totalBooks: unorganizedBooks.length,
      rows: [
        {
          id: 'unorganized',
          caseId: null,
          shelfId: null,
          name: defaultCaseName,
          books: unorganizedBooks,
        },
      ],
    });
  }

  return cabinets;
}

export function pickDefaultCabinetId(
  cabinets: readonly BookcaseCabinetModel[],
): string | null {
  const populated = cabinets.find((c) => c.totalBooks > 0);
  return (populated ?? cabinets[0])?.id ?? null;
}
