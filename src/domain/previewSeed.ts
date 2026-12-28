import { normalizeIsbn } from './isbn';
import type {
  BookCase,
  Library,
  LibraryBook,
  ReadingState,
  ShelfPlacement,
} from './models';

export interface CreatePreviewSeedLibraryParams {
  readonly id: string;
  readonly ownerId: string;
  readonly now: string;
}

const FALLBACK_BASE_TIME_MS = Date.parse('2026-01-01T00:00:00.000Z');
const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;

function offsetTime(baseMs: number, offsetMs: number): string {
  return new Date(baseMs + offsetMs).toISOString();
}

function isbnBookIds(isbn10: string): {
  readonly isbn13: string;
  readonly isbn10: string;
  readonly coverUrl: string;
} {
  const normalized = normalizeIsbn(isbn10);
  if (!normalized || !normalized.isbn10) {
    throw new Error(`Invalid preview seed ISBN-10: ${isbn10}`);
  }
  return {
    isbn13: normalized.isbn13,
    isbn10: normalized.isbn10,
    coverUrl: `https://covers.openlibrary.org/b/isbn/${normalized.isbn13}-M.jpg?default=false`,
  };
}

interface SeedBookSpec {
  readonly id: string;
  readonly title: string;
  readonly authors: readonly string[];
  readonly publishedYear: number;
  readonly pageCount: number;
  readonly isbn10: string | null;
  readonly placement: ShelfPlacement | null;
  readonly reading: ReadingState;
  readonly addedAt: string;
}

function buildSeedBook(spec: SeedBookSpec): LibraryBook {
  const ids = spec.isbn10 ? isbnBookIds(spec.isbn10) : null;
  return {
    id: spec.id,
    isbn13: ids?.isbn13 ?? null,
    isbn10: ids?.isbn10 ?? null,
    title: spec.title,
    authors: spec.authors,
    coverUrl: ids?.coverUrl ?? null,
    publishedYear: spec.publishedYear,
    pageCount: spec.pageCount,
    placement: spec.placement,
    reading: spec.reading,
    addedAt: spec.addedAt,
  };
}

/**
 * Builds a deterministic, realistic sample Library for preview environments.
 * Covers shelved cases, a shelfless case, unorganized books, all reading statuses,
 * both page and percentage progress, and a manual/no-cover fallback book.
 */
export function createPreviewSeedLibrary(
  params: CreatePreviewSeedLibraryParams,
): Library {
  const parsedBaseMs = Date.parse(params.now);
  const baseMs = Number.isNaN(parsedBaseMs) ? FALLBACK_BASE_TIME_MS : parsedBaseMs;

  const cases: readonly BookCase[] = [
    {
      id: 'seed-case-living-room',
      name: 'Living Room',
      order: 1,
      shelves: [
        {
          id: 'seed-shelf-lr-top',
          caseId: 'seed-case-living-room',
          name: 'Top Shelf',
          order: 1,
        },
        {
          id: 'seed-shelf-lr-middle',
          caseId: 'seed-case-living-room',
          name: 'Middle Shelf',
          order: 2,
        },
        {
          id: 'seed-shelf-lr-bottom',
          caseId: 'seed-case-living-room',
          name: 'Bottom Shelf',
          order: 3,
        },
      ],
    },
    {
      id: 'seed-case-home-office',
      name: 'Home Office',
      order: 2,
      shelves: [
        {
          id: 'seed-shelf-ho-engineering',
          caseId: 'seed-case-home-office',
          name: 'Engineering',
          order: 1,
        },
        {
          id: 'seed-shelf-ho-design',
          caseId: 'seed-case-home-office',
          name: 'Design & Craft',
          order: 2,
        },
      ],
    },
    {
      id: 'seed-case-nightstand',
      name: 'Nightstand',
      order: 3,
      shelves: [],
    },
  ];

  const books: readonly LibraryBook[] = [
    // Living Room -> Top Shelf
    buildSeedBook({
      id: 'seed-book-project-hail-mary',
      title: 'Project Hail Mary',
      authors: ['Andy Weir'],
      publishedYear: 2021,
      pageCount: 496,
      isbn10: '0593135202',
      placement: {
        caseId: 'seed-case-living-room',
        shelfId: 'seed-shelf-lr-top',
        position: 1,
      },
      reading: {
        status: 'reading',
        progress: { unit: 'page', current: 214, total: 496 },
        startedAt: offsetTime(baseMs, -5 * DAY_MS),
        finishedAt: null,
        updatedAt: offsetTime(baseMs, -2 * HOUR_MS),
      },
      addedAt: offsetTime(baseMs, -14 * DAY_MS),
    }),
    buildSeedBook({
      id: 'seed-book-dune',
      title: 'Dune',
      authors: ['Frank Herbert'],
      publishedYear: 1965,
      pageCount: 688,
      isbn10: '0441172717',
      placement: {
        caseId: 'seed-case-living-room',
        shelfId: 'seed-shelf-lr-top',
        position: 2,
      },
      reading: {
        status: 'read',
        progress: { unit: 'percentage', value: 100 },
        startedAt: offsetTime(baseMs, -28 * DAY_MS),
        finishedAt: offsetTime(baseMs, -18 * DAY_MS),
        updatedAt: offsetTime(baseMs, -18 * DAY_MS),
      },
      addedAt: offsetTime(baseMs, -29 * DAY_MS),
    }),
    buildSeedBook({
      id: 'seed-book-left-hand-of-darkness',
      title: 'The Left Hand of Darkness',
      authors: ['Ursula K. Le Guin'],
      publishedYear: 1969,
      pageCount: 304,
      isbn10: '0441478123',
      placement: {
        caseId: 'seed-case-living-room',
        shelfId: 'seed-shelf-lr-top',
        position: 3,
      },
      reading: {
        status: 'read',
        progress: { unit: 'percentage', value: 100 },
        startedAt: offsetTime(baseMs, -24 * DAY_MS),
        finishedAt: offsetTime(baseMs, -15 * DAY_MS),
        updatedAt: offsetTime(baseMs, -15 * DAY_MS),
      },
      addedAt: offsetTime(baseMs, -26 * DAY_MS),
    }),
    buildSeedBook({
      id: 'seed-book-piranesi',
      title: 'Piranesi',
      authors: ['Susanna Clarke'],
      publishedYear: 2020,
      pageCount: 272,
      isbn10: '163557563X',
      placement: {
        caseId: 'seed-case-living-room',
        shelfId: 'seed-shelf-lr-top',
        position: 4,
      },
      reading: {
        status: 'unread',
        progress: null,
        startedAt: null,
        finishedAt: null,
        updatedAt: null,
      },
      addedAt: offsetTime(baseMs, -10 * DAY_MS),
    }),

    // Living Room -> Middle Shelf
    buildSeedBook({
      id: 'seed-book-pachinko',
      title: 'Pachinko',
      authors: ['Min Jin Lee'],
      publishedYear: 2017,
      pageCount: 490,
      isbn10: '1455563927',
      placement: {
        caseId: 'seed-case-living-room',
        shelfId: 'seed-shelf-lr-middle',
        position: 1,
      },
      reading: {
        status: 'reading',
        progress: { unit: 'percentage', value: 68 },
        startedAt: offsetTime(baseMs, -9 * DAY_MS),
        finishedAt: null,
        updatedAt: offsetTime(baseMs, -8 * HOUR_MS),
      },
      addedAt: offsetTime(baseMs, -16 * DAY_MS),
    }),
    buildSeedBook({
      id: 'seed-book-klara-and-the-sun',
      title: 'Klara and the Sun',
      authors: ['Kazuo Ishiguro'],
      publishedYear: 2021,
      pageCount: 303,
      isbn10: '059331817X',
      placement: {
        caseId: 'seed-case-living-room',
        shelfId: 'seed-shelf-lr-middle',
        position: 2,
      },
      reading: {
        status: 'read',
        progress: { unit: 'percentage', value: 100 },
        startedAt: offsetTime(baseMs, -20 * DAY_MS),
        finishedAt: offsetTime(baseMs, -12 * DAY_MS),
        updatedAt: offsetTime(baseMs, -12 * DAY_MS),
      },
      addedAt: offsetTime(baseMs, -22 * DAY_MS),
    }),
    buildSeedBook({
      id: 'seed-book-secret-history',
      title: 'The Secret History',
      authors: ['Donna Tartt'],
      publishedYear: 1992,
      pageCount: 559,
      isbn10: '1400031702',
      placement: {
        caseId: 'seed-case-living-room',
        shelfId: 'seed-shelf-lr-middle',
        position: 3,
      },
      reading: {
        status: 'unread',
        progress: null,
        startedAt: null,
        finishedAt: null,
        updatedAt: null,
      },
      addedAt: offsetTime(baseMs, -8 * DAY_MS),
    }),

    // Living Room -> Bottom Shelf
    buildSeedBook({
      id: 'seed-book-sapiens',
      title: 'Sapiens: A Brief History of Humankind',
      authors: ['Yuval Noah Harari'],
      publishedYear: 2015,
      pageCount: 464,
      isbn10: '0062316095',
      placement: {
        caseId: 'seed-case-living-room',
        shelfId: 'seed-shelf-lr-bottom',
        position: 1,
      },
      reading: {
        status: 'read',
        progress: { unit: 'percentage', value: 100 },
        startedAt: offsetTime(baseMs, -25 * DAY_MS),
        finishedAt: offsetTime(baseMs, -19 * DAY_MS),
        updatedAt: offsetTime(baseMs, -19 * DAY_MS),
      },
      addedAt: offsetTime(baseMs, -27 * DAY_MS),
    }),
    buildSeedBook({
      id: 'seed-book-thinking-fast-and-slow',
      title: 'Thinking, Fast and Slow',
      authors: ['Daniel Kahneman'],
      publishedYear: 2011,
      pageCount: 499,
      isbn10: '0374533555',
      placement: {
        caseId: 'seed-case-living-room',
        shelfId: 'seed-shelf-lr-bottom',
        position: 2,
      },
      reading: {
        status: 'dnf',
        progress: { unit: 'percentage', value: 35 },
        startedAt: offsetTime(baseMs, -21 * DAY_MS),
        finishedAt: null,
        updatedAt: offsetTime(baseMs, -14 * DAY_MS),
      },
      addedAt: offsetTime(baseMs, -25 * DAY_MS),
    }),
    buildSeedBook({
      id: 'seed-book-power-broker',
      title: 'The Power Broker',
      authors: ['Robert A. Caro'],
      publishedYear: 1974,
      pageCount: 1246,
      isbn10: '0394720245',
      placement: {
        caseId: 'seed-case-living-room',
        shelfId: 'seed-shelf-lr-bottom',
        position: 3,
      },
      reading: {
        status: 'unread',
        progress: null,
        startedAt: null,
        finishedAt: null,
        updatedAt: null,
      },
      addedAt: offsetTime(baseMs, -6 * DAY_MS),
    }),

    // Home Office -> Engineering
    buildSeedBook({
      id: 'seed-book-ddia',
      title: 'Designing Data-Intensive Applications',
      authors: ['Martin Kleppmann'],
      publishedYear: 2017,
      pageCount: 616,
      isbn10: '1449373321',
      placement: {
        caseId: 'seed-case-home-office',
        shelfId: 'seed-shelf-ho-engineering',
        position: 1,
      },
      reading: {
        status: 'reading',
        progress: { unit: 'page', current: 312, total: 616 },
        startedAt: offsetTime(baseMs, -12 * DAY_MS),
        finishedAt: null,
        updatedAt: offsetTime(baseMs, -1 * DAY_MS),
      },
      addedAt: offsetTime(baseMs, -18 * DAY_MS),
    }),
    buildSeedBook({
      id: 'seed-book-pragmatic-programmer',
      title: 'The Pragmatic Programmer',
      authors: ['David Thomas', 'Andrew Hunt'],
      publishedYear: 2019,
      pageCount: 352,
      isbn10: '0135957052',
      placement: {
        caseId: 'seed-case-home-office',
        shelfId: 'seed-shelf-ho-engineering',
        position: 2,
      },
      reading: {
        status: 'read',
        progress: { unit: 'percentage', value: 100 },
        startedAt: offsetTime(baseMs, -27 * DAY_MS),
        finishedAt: offsetTime(baseMs, -20 * DAY_MS),
        updatedAt: offsetTime(baseMs, -20 * DAY_MS),
      },
      addedAt: offsetTime(baseMs, -28 * DAY_MS),
    }),
    buildSeedBook({
      id: 'seed-book-philosophy-of-software-design',
      title: 'A Philosophy of Software Design',
      authors: ['John Ousterhout'],
      publishedYear: 2018,
      pageCount: 190,
      isbn10: '1732102201',
      placement: {
        caseId: 'seed-case-home-office',
        shelfId: 'seed-shelf-ho-engineering',
        position: 3,
      },
      reading: {
        status: 'read',
        progress: { unit: 'percentage', value: 100 },
        startedAt: offsetTime(baseMs, -17 * DAY_MS),
        finishedAt: offsetTime(baseMs, -11 * DAY_MS),
        updatedAt: offsetTime(baseMs, -11 * DAY_MS),
      },
      addedAt: offsetTime(baseMs, -19 * DAY_MS),
    }),

    // Home Office -> Design & Craft
    buildSeedBook({
      id: 'seed-book-design-of-everyday-things',
      title: 'The Design of Everyday Things',
      authors: ['Don Norman'],
      publishedYear: 2013,
      pageCount: 368,
      isbn10: '0465050654',
      placement: {
        caseId: 'seed-case-home-office',
        shelfId: 'seed-shelf-ho-design',
        position: 1,
      },
      reading: {
        status: 'read',
        progress: { unit: 'percentage', value: 100 },
        startedAt: offsetTime(baseMs, -23 * DAY_MS),
        finishedAt: offsetTime(baseMs, -16 * DAY_MS),
        updatedAt: offsetTime(baseMs, -16 * DAY_MS),
      },
      addedAt: offsetTime(baseMs, -24 * DAY_MS),
    }),
    buildSeedBook({
      id: 'seed-book-elements-of-typographic-style',
      title: 'The Elements of Typographic Style',
      authors: ['Robert Bringhurst'],
      publishedYear: 2012,
      pageCount: 398,
      isbn10: '0881792128',
      placement: {
        caseId: 'seed-case-home-office',
        shelfId: 'seed-shelf-ho-design',
        position: 2,
      },
      reading: {
        status: 'unread',
        progress: null,
        startedAt: null,
        finishedAt: null,
        updatedAt: null,
      },
      addedAt: offsetTime(baseMs, -7 * DAY_MS),
    }),

    // Nightstand (shelfless bookcase)
    buildSeedBook({
      id: 'seed-book-atomic-habits',
      title: 'Atomic Habits',
      authors: ['James Clear'],
      publishedYear: 2018,
      pageCount: 320,
      isbn10: '0735211299',
      placement: {
        caseId: 'seed-case-nightstand',
        shelfId: null,
        position: 1,
      },
      reading: {
        status: 'reading',
        progress: { unit: 'page', current: 78, total: 320 },
        startedAt: offsetTime(baseMs, -4 * DAY_MS),
        finishedAt: null,
        updatedAt: offsetTime(baseMs, -2 * DAY_MS),
      },
      addedAt: offsetTime(baseMs, -5 * DAY_MS),
    }),
    buildSeedBook({
      id: 'seed-book-meditations',
      title: 'Meditations',
      authors: ['Marcus Aurelius'],
      publishedYear: 2002,
      pageCount: 254,
      isbn10: '0812968255',
      placement: {
        caseId: 'seed-case-nightstand',
        shelfId: null,
        position: 2,
      },
      reading: {
        status: 'unread',
        progress: null,
        startedAt: null,
        finishedAt: null,
        updatedAt: null,
      },
      addedAt: offsetTime(baseMs, -3 * DAY_MS),
    }),

    // Unorganized
    buildSeedBook({
      id: 'seed-book-tomorrow-and-tomorrow',
      title: 'Tomorrow, and Tomorrow, and Tomorrow',
      authors: ['Gabrielle Zevin'],
      publishedYear: 2022,
      pageCount: 416,
      isbn10: '0593321200',
      placement: null,
      reading: {
        status: 'unread',
        progress: null,
        startedAt: null,
        finishedAt: null,
        updatedAt: null,
      },
      addedAt: offsetTime(baseMs, -3 * HOUR_MS),
    }),
    buildSeedBook({
      id: 'seed-book-field-notes-home-libraries',
      title: 'Field Notes on Home Libraries',
      authors: ['Preview Edition'],
      publishedYear: 2024,
      pageCount: 212,
      isbn10: null,
      placement: null,
      reading: {
        status: 'unread',
        progress: null,
        startedAt: null,
        finishedAt: null,
        updatedAt: null,
      },
      addedAt: offsetTime(baseMs, -1 * HOUR_MS),
    }),
  ];

  return {
    id: params.id,
    ownerId: params.ownerId,
    name: 'My Library',
    cases,
    books,
    createdAt: offsetTime(baseMs, -30 * DAY_MS),
    updatedAt: offsetTime(baseMs, 0),
  };
}
