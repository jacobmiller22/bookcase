import type { UserVisibility } from '../../src/domain/auth';
import type {
  BookCase,
  Library,
  LibraryBook,
  ReadingState,
  ShelfPlacement,
} from '../../src/domain/models';
import type {
  PostBookSnapshot,
  PostPayload,
  PostType,
  PostVisibility,
} from '../../src/domain/posts';

export interface BotUserSeed {
  readonly id: string;
  readonly handle: string;
  readonly displayName: string;
  readonly avatarUrl: string | null;
  readonly bio: string;
  readonly visibility: UserVisibility;
  readonly isBot: true;
  readonly onboardedAt: string;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface BotPostSeed {
  readonly id: string;
  readonly authorId: string;
  readonly type: PostType;
  readonly libraryId: string;
  readonly libraryBookId: string;
  readonly book: PostBookSnapshot;
  readonly payload: PostPayload;
  readonly note: string | null;
  readonly visibility: PostVisibility;
  readonly clientSessionKey: string | null;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface BotPersonaDataset {
  readonly user: BotUserSeed;
  readonly library: Library;
  readonly posts: readonly BotPostSeed[];
}

export interface BotFollowEdge {
  readonly followerId: string;
  readonly followeeId: string;
  readonly createdAt: string;
  readonly respondedAt: string;
}

export interface BotSeedDataset {
  readonly personas: readonly BotPersonaDataset[];
  readonly follows: readonly BotFollowEdge[];
}

const FALLBACK_BASE_TIME_MS = Date.parse('2026-12-30T12:00:00.000Z');
const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;

function offsetTime(baseMs: number, offsetMs: number): string {
  return new Date(baseMs + offsetMs).toISOString();
}

function normalizeIsbn10(raw: string): {
  readonly isbn13: string;
  readonly isbn10: string;
  readonly coverUrl: string;
} {
  const clean = raw.replace(/[-\s]/g, '').toUpperCase();
  if (!/^\d{9}[\dX]$/.test(clean)) {
    throw new Error(`Invalid bot seed ISBN-10 format: ${raw}`);
  }
  let sum10 = 0;
  for (let i = 0; i < 10; i += 1) {
    const ch = clean[i]!;
    sum10 += (ch === 'X' ? 10 : Number(ch)) * (10 - i);
  }
  if (sum10 % 11 !== 0) {
    throw new Error(`Invalid bot seed ISBN-10 checksum: ${raw}`);
  }

  const core = `978${clean.slice(0, 9)}`;
  let sum13 = 0;
  for (let i = 0; i < 12; i += 1) {
    sum13 += Number(core[i]) * (i % 2 === 0 ? 1 : 3);
  }
  const checkDigit = (10 - (sum13 % 10)) % 10;
  const isbn13 = `${core}${checkDigit}`;

  return {
    isbn13,
    isbn10: clean,
    coverUrl: `https://covers.openlibrary.org/b/isbn/${isbn13}-L.jpg?default=false`,
  };
}

interface BookSpec {
  readonly slug: string;
  readonly title: string;
  readonly authors: readonly string[];
  readonly publishedYear: number;
  readonly pageCount: number;
  readonly isbn10: string;
  readonly caseSlug: string | null;
  readonly shelfSlug: string | null;
  readonly position: number | null;
  readonly reading: ReadingState;
  readonly addedDaysAgo: number;
}

interface ShelfSpec {
  readonly slug: string;
  readonly name: string;
}

interface CaseSpec {
  readonly slug: string;
  readonly name: string;
  readonly shelves: readonly ShelfSpec[];
}

interface PostSpec {
  readonly slug: string;
  readonly bookSlug: string;
  readonly type: PostType;
  readonly payload: PostPayload;
  readonly note: string | null;
  readonly daysAgo: number;
  readonly hoursOffset?: number;
}

interface PersonaSpec {
  readonly handle: string;
  readonly displayName: string;
  readonly bio: string;
  readonly joinedDaysAgo: number;
  readonly libraryName: string;
  readonly cases: readonly CaseSpec[];
  readonly books: readonly BookSpec[];
  readonly posts: readonly PostSpec[];
}

function buildBook(
  handle: string,
  baseMs: number,
  spec: BookSpec,
): LibraryBook {
  const ids = normalizeIsbn10(spec.isbn10);
  const placement: ShelfPlacement | null =
    spec.caseSlug !== null && spec.position !== null
      ? {
          caseId: `bot-case-${handle}-${spec.caseSlug}`,
          shelfId:
            spec.shelfSlug !== null
              ? `bot-shelf-${handle}-${spec.shelfSlug}`
              : null,
          position: spec.position,
        }
      : null;

  return {
    id: `bot-book-${handle}-${spec.slug}`,
    isbn13: ids.isbn13,
    isbn10: ids.isbn10,
    title: spec.title,
    authors: spec.authors,
    coverUrl: ids.coverUrl,
    publishedYear: spec.publishedYear,
    pageCount: spec.pageCount,
    placement,
    reading: spec.reading,
    addedAt: offsetTime(baseMs, -spec.addedDaysAgo * DAY_MS),
  };
}

function toSnapshot(book: LibraryBook): PostBookSnapshot {
  return {
    title: book.title,
    authors: [...book.authors],
    coverUrl: book.coverUrl,
    isbn13: book.isbn13,
    pageCount: book.pageCount,
  };
}

function reading(
  baseMs: number,
  current: number,
  total: number,
  startedDaysAgo: number,
  updatedDaysAgo: number,
): ReadingState {
  return {
    status: 'reading',
    progress: { unit: 'page', current, total },
    startedAt: offsetTime(baseMs, -startedDaysAgo * DAY_MS),
    finishedAt: null,
    updatedAt: offsetTime(baseMs, -updatedDaysAgo * DAY_MS),
  };
}

function readingPct(
  baseMs: number,
  value: number,
  startedDaysAgo: number,
  updatedDaysAgo: number,
): ReadingState {
  return {
    status: 'reading',
    progress: { unit: 'percentage', value },
    startedAt: offsetTime(baseMs, -startedDaysAgo * DAY_MS),
    finishedAt: null,
    updatedAt: offsetTime(baseMs, -updatedDaysAgo * DAY_MS),
  };
}

function finished(
  baseMs: number,
  startedDaysAgo: number,
  finishedDaysAgo: number,
): ReadingState {
  const finishedAt = offsetTime(baseMs, -finishedDaysAgo * DAY_MS);
  return {
    status: 'read',
    progress: { unit: 'percentage', value: 100 },
    startedAt: offsetTime(baseMs, -startedDaysAgo * DAY_MS),
    finishedAt,
    updatedAt: finishedAt,
  };
}

function unread(): ReadingState {
  return {
    status: 'unread',
    progress: null,
    startedAt: null,
    finishedAt: null,
    updatedAt: null,
  };
}

function dnfPct(
  baseMs: number,
  value: number,
  startedDaysAgo: number,
  updatedDaysAgo: number,
): ReadingState {
  return {
    status: 'dnf',
    progress: { unit: 'percentage', value },
    startedAt: offsetTime(baseMs, -startedDaysAgo * DAY_MS),
    finishedAt: null,
    updatedAt: offsetTime(baseMs, -updatedDaysAgo * DAY_MS),
  };
}

function createPersonaSpecs(baseMs: number): readonly PersonaSpec[] {
  return [
    // 1. maren_reads — Speculative fiction & literary sci-fi
    {
      handle: 'maren_reads',
      displayName: 'Maren Lindqvist',
      bio: 'Speculative fiction, eerie architecture, and slow winter reads.',
      joinedDaysAgo: 58,
      libraryName: 'Maren’s Shelves',
      cases: [
        {
          slug: 'parlor',
          name: 'Parlor Bookcase',
          shelves: [
            { slug: 'speculative', name: 'Speculative & Weird' },
            { slug: 'favorites', name: 'All-Time Favorites' },
          ],
        },
        {
          slug: 'nightstand',
          name: 'Nightstand',
          shelves: [],
        },
      ],
      books: [
        {
          slug: 'piranesi',
          title: 'Piranesi',
          authors: ['Susanna Clarke'],
          publishedYear: 2020,
          pageCount: 272,
          isbn10: '163557563X',
          caseSlug: 'parlor',
          shelfSlug: 'favorites',
          position: 1,
          reading: finished(baseMs, 26, 16),
          addedDaysAgo: 55,
        },
        {
          slug: 'station-eleven',
          title: 'Station Eleven',
          authors: ['Emily St. John Mandel'],
          publishedYear: 2014,
          pageCount: 333,
          isbn10: '0804172447',
          caseSlug: 'parlor',
          shelfSlug: 'favorites',
          position: 2,
          reading: finished(baseMs, 42, 31),
          addedDaysAgo: 55,
        },
        {
          slug: 'left-hand-of-darkness',
          title: 'The Left Hand of Darkness',
          authors: ['Ursula K. Le Guin'],
          publishedYear: 1969,
          pageCount: 304,
          isbn10: '0441478123',
          caseSlug: 'parlor',
          shelfSlug: 'speculative',
          position: 1,
          reading: reading(baseMs, 198, 304, 7, 1),
          addedDaysAgo: 40,
        },
        {
          slug: 'annihilation',
          title: 'Annihilation',
          authors: ['Jeff VanderMeer'],
          publishedYear: 2014,
          pageCount: 195,
          isbn10: '0374104093',
          caseSlug: 'parlor',
          shelfSlug: 'speculative',
          position: 2,
          reading: finished(baseMs, 19, 12),
          addedDaysAgo: 35,
        },
        {
          slug: 'sea-of-tranquility',
          title: 'Sea of Tranquility',
          authors: ['Emily St. John Mandel'],
          publishedYear: 2022,
          pageCount: 255,
          isbn10: '0593321448',
          caseSlug: 'parlor',
          shelfSlug: 'speculative',
          position: 3,
          reading: unread(),
          addedDaysAgo: 18,
        },
        {
          slug: 'never-let-me-go',
          title: 'Never Let Me Go',
          authors: ['Kazuo Ishiguro'],
          publishedYear: 2005,
          pageCount: 288,
          isbn10: '1400078776',
          caseSlug: 'parlor',
          shelfSlug: 'favorites',
          position: 3,
          reading: finished(baseMs, 50, 41),
          addedDaysAgo: 52,
        },
        {
          slug: 'klara-and-the-sun',
          title: 'Klara and the Sun',
          authors: ['Kazuo Ishiguro'],
          publishedYear: 2021,
          pageCount: 303,
          isbn10: '059331817X',
          caseSlug: 'nightstand',
          shelfSlug: null,
          position: 1,
          reading: readingPct(baseMs, 42, 4, 2),
          addedDaysAgo: 15,
        },
        {
          slug: 'the-overstory',
          title: 'The Overstory',
          authors: ['Richard Powers'],
          publishedYear: 2018,
          pageCount: 502,
          isbn10: '039335668X',
          caseSlug: null,
          shelfSlug: null,
          position: null,
          reading: unread(),
          addedDaysAgo: 6,
        },
      ],
      posts: [
        {
          slug: 'left-hand-progress',
          bookSlug: 'left-hand-of-darkness',
          type: 'reading_progress',
          payload: {
            type: 'reading_progress',
            from: { unit: 'page', current: 142, total: 304 },
            to: { unit: 'page', current: 198, total: 304 },
            deltaPages: 56,
            deltaPct: 18,
          },
          note: 'The crossing across the Gobrin Ice is some of the starkest, cleanest prose Le Guin ever wrote.',
          daysAgo: 1,
        },
        {
          slug: 'klara-started',
          bookSlug: 'klara-and-the-sun',
          type: 'book_started',
          payload: { type: 'book_started', fromStatus: 'unread' },
          note: 'Saving this for quiet evenings with tea.',
          daysAgo: 4,
        },
        {
          slug: 'annihilation-finished',
          bookSlug: 'annihilation',
          type: 'book_finished',
          payload: {
            type: 'book_finished',
            startedAt: offsetTime(baseMs, -19 * DAY_MS),
            finishedAt: offsetTime(baseMs, -12 * DAY_MS),
            pageCount: 195,
          },
          note: 'Short enough to read in two sittings, strange enough to linger for weeks.',
          daysAgo: 12,
        },
        {
          slug: 'piranesi-finished',
          bookSlug: 'piranesi',
          type: 'book_finished',
          payload: {
            type: 'book_finished',
            startedAt: offsetTime(baseMs, -26 * DAY_MS),
            finishedAt: offsetTime(baseMs, -16 * DAY_MS),
            pageCount: 272,
          },
          note: 'My third reread and the House still feels completely real.',
          daysAgo: 16,
        },
      ],
    },

    // 2. devon_stack — Software engineering, systems & noir
    {
      handle: 'devon_stack',
      displayName: 'Devon Okafor',
      bio: 'Distributed systems by day, detective paperbacks by night.',
      joinedDaysAgo: 56,
      libraryName: 'Devon’s Library',
      cases: [
        {
          slug: 'office',
          name: 'Home Office',
          shelves: [
            { slug: 'systems', name: 'Systems & Infra' },
            { slug: 'craft', name: 'Software Craft' },
          ],
        },
        {
          slug: 'den',
          name: 'Reading Chair',
          shelves: [{ slug: 'noir', name: 'Noir & Crime' }],
        },
      ],
      books: [
        {
          slug: 'ddia',
          title: 'Designing Data-Intensive Applications',
          authors: ['Martin Kleppmann'],
          publishedYear: 2017,
          pageCount: 616,
          isbn10: '1449373321',
          caseSlug: 'office',
          shelfSlug: 'systems',
          position: 1,
          reading: reading(baseMs, 410, 616, 20, 2),
          addedDaysAgo: 50,
        },
        {
          slug: 'database-internals',
          title: 'Database Internals',
          authors: ['Alex Petrov'],
          publishedYear: 2019,
          pageCount: 376,
          isbn10: '1492040347',
          caseSlug: 'office',
          shelfSlug: 'systems',
          position: 2,
          reading: unread(),
          addedDaysAgo: 32,
        },
        {
          slug: 'pragmatic-programmer',
          title: 'The Pragmatic Programmer',
          authors: ['David Thomas', 'Andrew Hunt'],
          publishedYear: 2019,
          pageCount: 352,
          isbn10: '0135957052',
          caseSlug: 'office',
          shelfSlug: 'craft',
          position: 1,
          reading: finished(baseMs, 48, 38),
          addedDaysAgo: 54,
        },
        {
          slug: 'philosophy-software-design',
          title: 'A Philosophy of Software Design',
          authors: ['John Ousterhout'],
          publishedYear: 2018,
          pageCount: 190,
          isbn10: '1732102201',
          caseSlug: 'office',
          shelfSlug: 'craft',
          position: 2,
          reading: finished(baseMs, 34, 27),
          addedDaysAgo: 45,
        },
        {
          slug: 'clean-architecture',
          title: 'Clean Architecture',
          authors: ['Robert C. Martin'],
          publishedYear: 2017,
          pageCount: 432,
          isbn10: '0134494164',
          caseSlug: 'office',
          shelfSlug: 'craft',
          position: 3,
          reading: dnfPct(baseMs, 45, 44, 29),
          addedDaysAgo: 48,
        },
        {
          slug: 'the-big-sleep',
          title: 'The Big Sleep',
          authors: ['Raymond Chandler'],
          publishedYear: 1939,
          pageCount: 231,
          isbn10: '0394758285',
          caseSlug: 'den',
          shelfSlug: 'noir',
          position: 1,
          reading: finished(baseMs, 14, 9),
          addedDaysAgo: 25,
        },
        {
          slug: 'the-long-goodbye',
          title: 'The Long Goodbye',
          authors: ['Raymond Chandler'],
          publishedYear: 1953,
          pageCount: 379,
          isbn10: '0394757688',
          caseSlug: 'den',
          shelfSlug: 'noir',
          position: 2,
          reading: reading(baseMs, 95, 379, 5, 1),
          addedDaysAgo: 12,
        },
        {
          slug: 'maltese-falcon',
          title: 'The Maltese Falcon',
          authors: ['Dashiell Hammett'],
          publishedYear: 1930,
          pageCount: 217,
          isbn10: '0679722645',
          caseSlug: 'den',
          shelfSlug: 'noir',
          position: 3,
          reading: unread(),
          addedDaysAgo: 8,
        },
      ],
      posts: [
        {
          slug: 'ddia-progress',
          bookSlug: 'ddia',
          type: 'reading_progress',
          payload: {
            type: 'reading_progress',
            from: { unit: 'page', current: 345, total: 616 },
            to: { unit: 'page', current: 410, total: 616 },
            deltaPages: 65,
            deltaPct: 11,
          },
          note: 'Chapter 9 on consensus and linearizability is worth every slow reread.',
          daysAgo: 2,
        },
        {
          slug: 'big-sleep-finished',
          bookSlug: 'the-big-sleep',
          type: 'book_finished',
          payload: {
            type: 'book_finished',
            startedAt: offsetTime(baseMs, -14 * DAY_MS),
            finishedAt: offsetTime(baseMs, -9 * DAY_MS),
            pageCount: 231,
          },
          note: 'Pure rain-slicked LA atmosphere. Straight into The Long Goodbye next.',
          daysAgo: 9,
        },
        {
          slug: 'long-goodbye-started',
          bookSlug: 'the-long-goodbye',
          type: 'book_started',
          payload: { type: 'book_started', fromStatus: 'unread' },
          note: null,
          daysAgo: 5,
        },
        {
          slug: 'clean-arch-dnf',
          bookSlug: 'clean-architecture',
          type: 'book_dnf',
          payload: {
            type: 'book_dnf',
            atProgress: { unit: 'percentage', value: 45 },
          },
          note: 'Useful framing early on, but Ousterhout says more in half the pages.',
          daysAgo: 21,
        },
      ],
    },

    // 3. claire_paperbacks — Literary fiction, translated novels, essays
    {
      handle: 'claire_paperbacks',
      displayName: 'Claire Beaumont',
      bio: 'Translated fiction, slim paperbacks, and essays scribbled in margins.',
      joinedDaysAgo: 54,
      libraryName: 'Claire’s Books',
      cases: [
        {
          slug: 'living-room',
          name: 'Living Room',
          shelves: [
            { slug: 'literary', name: 'Literary Fiction' },
            { slug: 'essays', name: 'Essays & Memoir' },
          ],
        },
        {
          slug: 'tote',
          name: 'Canvas Tote',
          shelves: [],
        },
      ],
      books: [
        {
          slug: 'pachinko',
          title: 'Pachinko',
          authors: ['Min Jin Lee'],
          publishedYear: 2017,
          pageCount: 490,
          isbn10: '1455563927',
          caseSlug: 'living-room',
          shelfSlug: 'literary',
          position: 1,
          reading: finished(baseMs, 32, 18),
          addedDaysAgo: 48,
        },
        {
          slug: 'secret-history',
          title: 'The Secret History',
          authors: ['Donna Tartt'],
          publishedYear: 1992,
          pageCount: 559,
          isbn10: '1400031702',
          caseSlug: 'living-room',
          shelfSlug: 'literary',
          position: 2,
          reading: finished(baseMs, 52, 39),
          addedDaysAgo: 53,
        },
        {
          slug: 'my-brilliant-friend',
          title: 'My Brilliant Friend',
          authors: ['Elena Ferrante'],
          publishedYear: 2012,
          pageCount: 331,
          isbn10: '1609450787',
          caseSlug: 'living-room',
          shelfSlug: 'literary',
          position: 3,
          reading: reading(baseMs, 210, 331, 8, 1),
          addedDaysAgo: 30,
        },
        {
          slug: 'tomorrow-and-tomorrow',
          title: 'Tomorrow, and Tomorrow, and Tomorrow',
          authors: ['Gabrielle Zevin'],
          publishedYear: 2022,
          pageCount: 416,
          isbn10: '0593321200',
          caseSlug: 'tote',
          shelfSlug: null,
          position: 1,
          reading: unread(),
          addedDaysAgo: 10,
        },
        {
          slug: 'slouching-towards-bethlehem',
          title: 'Slouching Towards Bethlehem',
          authors: ['Joan Didion'],
          publishedYear: 1968,
          pageCount: 238,
          isbn10: '0374531382',
          caseSlug: 'living-room',
          shelfSlug: 'essays',
          position: 1,
          reading: finished(baseMs, 22, 14),
          addedDaysAgo: 38,
        },
        {
          slug: 'crying-in-h-mart',
          title: 'Crying in H Mart',
          authors: ['Michelle Zauner'],
          publishedYear: 2021,
          pageCount: 256,
          isbn10: '0525657746',
          caseSlug: 'living-room',
          shelfSlug: 'essays',
          position: 2,
          reading: finished(baseMs, 11, 5),
          addedDaysAgo: 20,
        },
        {
          slug: 'lincoln-in-the-bardo',
          title: 'Lincoln in the Bardo',
          authors: ['George Saunders'],
          publishedYear: 2017,
          pageCount: 343,
          isbn10: '0812995341',
          caseSlug: 'living-room',
          shelfSlug: 'literary',
          position: 4,
          reading: unread(),
          addedDaysAgo: 12,
        },
        {
          slug: 'the-vegetarian',
          title: 'The Vegetarian',
          authors: ['Han Kang'],
          publishedYear: 2015,
          pageCount: 188,
          isbn10: '1101906111',
          caseSlug: 'living-room',
          shelfSlug: 'literary',
          position: 5,
          reading: unread(),
          addedDaysAgo: 3,
        },
      ],
      posts: [
        {
          slug: 'ferrante-progress',
          bookSlug: 'my-brilliant-friend',
          type: 'reading_progress',
          payload: {
            type: 'reading_progress',
            from: { unit: 'page', current: 130, total: 331 },
            to: { unit: 'page', current: 210, total: 331 },
            deltaPages: 80,
            deltaPct: 24,
          },
          note: 'Naples feels electric on every page. Already ordered book two.',
          daysAgo: 1,
        },
        {
          slug: 'hmart-finished',
          bookSlug: 'crying-in-h-mart',
          type: 'book_finished',
          payload: {
            type: 'book_finished',
            startedAt: offsetTime(baseMs, -11 * DAY_MS),
            finishedAt: offsetTime(baseMs, -5 * DAY_MS),
            pageCount: 256,
          },
          note: 'Devastating and deeply comforting all at once.',
          daysAgo: 5,
        },
        {
          slug: 'vegetarian-added',
          bookSlug: 'the-vegetarian',
          type: 'book_added',
          payload: {
            type: 'book_added',
            caseName: 'Living Room',
            shelfName: 'Literary Fiction',
          },
          note: 'Picked up from the neighborhood bookshop this afternoon.',
          daysAgo: 3,
        },
      ],
    },

    // 4. tomas_history — Narrative history, biographies, urban planning
    {
      handle: 'tomas_history',
      displayName: 'Tomás Herrera',
      bio: '1,000-page biographies, cities, and maritime history.',
      joinedDaysAgo: 52,
      libraryName: 'Tomás’s Study',
      cases: [
        {
          slug: 'study',
          name: 'Study Wall',
          shelves: [
            { slug: 'biography', name: 'Biographies & Cities' },
            { slug: 'world', name: 'World History' },
          ],
        },
      ],
      books: [
        {
          slug: 'power-broker',
          title: 'The Power Broker',
          authors: ['Robert A. Caro'],
          publishedYear: 1974,
          pageCount: 1246,
          isbn10: '0394720245',
          caseSlug: 'study',
          shelfSlug: 'biography',
          position: 1,
          reading: reading(baseMs, 640, 1246, 35, 2),
          addedDaysAgo: 50,
        },
        {
          slug: 'team-of-rivals',
          title: 'Team of Rivals',
          authors: ['Doris Kearns Goodwin'],
          publishedYear: 2005,
          pageCount: 916,
          isbn10: '0743270754',
          caseSlug: 'study',
          shelfSlug: 'biography',
          position: 2,
          reading: finished(baseMs, 49, 25),
          addedDaysAgo: 51,
        },
        {
          slug: 'death-and-life',
          title: 'The Death and Life of Great American Cities',
          authors: ['Jane Jacobs'],
          publishedYear: 1961,
          pageCount: 458,
          isbn10: '067974195X',
          caseSlug: 'study',
          shelfSlug: 'biography',
          position: 3,
          reading: finished(baseMs, 41, 30),
          addedDaysAgo: 46,
        },
        {
          slug: 'sapiens',
          title: 'Sapiens: A Brief History of Humankind',
          authors: ['Yuval Noah Harari'],
          publishedYear: 2015,
          pageCount: 464,
          isbn10: '0062316095',
          caseSlug: 'study',
          shelfSlug: 'world',
          position: 1,
          reading: finished(baseMs, 28, 19),
          addedDaysAgo: 40,
        },
        {
          slug: 'silk-roads',
          title: 'The Silk Roads',
          authors: ['Peter Frankopan'],
          publishedYear: 2015,
          pageCount: 636,
          isbn10: '1101912375',
          caseSlug: 'study',
          shelfSlug: 'world',
          position: 2,
          reading: readingPct(baseMs, 28, 9, 4),
          addedDaysAgo: 22,
        },
        {
          slug: 'devil-in-white-city',
          title: 'The Devil in the White City',
          authors: ['Erik Larson'],
          publishedYear: 2003,
          pageCount: 447,
          isbn10: '0375725601',
          caseSlug: 'study',
          shelfSlug: 'world',
          position: 3,
          reading: finished(baseMs, 17, 10),
          addedDaysAgo: 30,
        },
        {
          slug: 'endurance',
          title: 'Endurance',
          authors: ['Alfred Lansing'],
          publishedYear: 1959,
          pageCount: 357,
          isbn10: '0465062881',
          caseSlug: 'study',
          shelfSlug: 'world',
          position: 4,
          reading: unread(),
          addedDaysAgo: 7,
        },
        {
          slug: 'wright-brothers',
          title: 'The Wright Brothers',
          authors: ['David McCullough'],
          publishedYear: 2015,
          pageCount: 320,
          isbn10: '1476728755',
          caseSlug: null,
          shelfSlug: null,
          position: null,
          reading: unread(),
          addedDaysAgo: 4,
        },
      ],
      posts: [
        {
          slug: 'power-broker-progress',
          bookSlug: 'power-broker',
          type: 'reading_progress',
          payload: {
            type: 'reading_progress',
            from: { unit: 'page', current: 580, total: 1246 },
            to: { unit: 'page', current: 640, total: 1246 },
            deltaPages: 60,
            deltaPct: 5,
          },
          note: 'Past the halfway mark! The Jones Beach chapters are a masterclass in political detail.',
          daysAgo: 2,
        },
        {
          slug: 'devil-finished',
          bookSlug: 'devil-in-white-city',
          type: 'book_finished',
          payload: {
            type: 'book_finished',
            startedAt: offsetTime(baseMs, -17 * DAY_MS),
            finishedAt: offsetTime(baseMs, -10 * DAY_MS),
            pageCount: 447,
          },
          note: 'Reads like a thriller, especially the World’s Fair engineering battles.',
          daysAgo: 10,
        },
        {
          slug: 'silk-roads-started',
          bookSlug: 'silk-roads',
          type: 'book_started',
          payload: { type: 'book_started', fromStatus: 'unread' },
          note: null,
          daysAgo: 9,
        },
      ],
    },

    // 5. priya_shelves — Fantasy, mythology retellings, worldbuilding
    {
      handle: 'priya_shelves',
      displayName: 'Priya Subramanian',
      bio: 'Epic fantasy, myth retellings, and way too many hardcovers.',
      joinedDaysAgo: 50,
      libraryName: 'Priya’s Library',
      cases: [
        {
          slug: 'oak',
          name: 'Tall Oak Case',
          shelves: [
            { slug: 'epic', name: 'Epic Fantasy' },
            { slug: 'myth', name: 'Myth & Folklore' },
          ],
        },
        {
          slug: 'desk',
          name: 'Desk Stack',
          shelves: [],
        },
      ],
      books: [
        {
          slug: 'way-of-kings',
          title: 'The Way of Kings',
          authors: ['Brandon Sanderson'],
          publishedYear: 2010,
          pageCount: 1007,
          isbn10: '0765365278',
          caseSlug: 'oak',
          shelfSlug: 'epic',
          position: 1,
          reading: finished(baseMs, 45, 29),
          addedDaysAgo: 49,
        },
        {
          slug: 'name-of-the-wind',
          title: 'The Name of the Wind',
          authors: ['Patrick Rothfuss'],
          publishedYear: 2007,
          pageCount: 662,
          isbn10: '0756404746',
          caseSlug: 'oak',
          shelfSlug: 'epic',
          position: 2,
          reading: finished(baseMs, 36, 22),
          addedDaysAgo: 44,
        },
        {
          slug: 'fifth-season',
          title: 'The Fifth Season',
          authors: ['N. K. Jemisin'],
          publishedYear: 2015,
          pageCount: 468,
          isbn10: '0316229296',
          caseSlug: 'oak',
          shelfSlug: 'epic',
          position: 3,
          reading: reading(baseMs, 285, 468, 6, 1),
          addedDaysAgo: 26,
        },
        {
          slug: 'circe',
          title: 'Circe',
          authors: ['Madeline Miller'],
          publishedYear: 2018,
          pageCount: 393,
          isbn10: '0316556343',
          caseSlug: 'oak',
          shelfSlug: 'myth',
          position: 1,
          reading: finished(baseMs, 20, 11),
          addedDaysAgo: 35,
        },
        {
          slug: 'song-of-achilles',
          title: 'The Song of Achilles',
          authors: ['Madeline Miller'],
          publishedYear: 2011,
          pageCount: 378,
          isbn10: '0062060627',
          caseSlug: 'oak',
          shelfSlug: 'myth',
          position: 2,
          reading: finished(baseMs, 30, 24),
          addedDaysAgo: 40,
        },
        {
          slug: 'goblin-emperor',
          title: 'The Goblin Emperor',
          authors: ['Katherine Addison'],
          publishedYear: 2014,
          pageCount: 446,
          isbn10: '0765365685',
          caseSlug: 'desk',
          shelfSlug: null,
          position: 1,
          reading: unread(),
          addedDaysAgo: 14,
        },
        {
          slug: 'american-gods',
          title: 'American Gods',
          authors: ['Neil Gaiman'],
          publishedYear: 2001,
          pageCount: 465,
          isbn10: '0062572113',
          caseSlug: 'oak',
          shelfSlug: 'myth',
          position: 3,
          reading: unread(),
          addedDaysAgo: 9,
        },
        {
          slug: 'blade-itself',
          title: 'The Blade Itself',
          authors: ['Joe Abercrombie'],
          publishedYear: 2006,
          pageCount: 515,
          isbn10: '0316387312',
          caseSlug: 'oak',
          shelfSlug: 'epic',
          position: 4,
          reading: unread(),
          addedDaysAgo: 2,
        },
      ],
      posts: [
        {
          slug: 'fifth-season-progress',
          bookSlug: 'fifth-season',
          type: 'reading_progress',
          payload: {
            type: 'reading_progress',
            from: { unit: 'page', current: 210, total: 468 },
            to: { unit: 'page', current: 285, total: 468 },
            deltaPages: 75,
            deltaPct: 16,
          },
          note: 'The worldbuilding in the Stillness is unlike anything else in fantasy.',
          daysAgo: 1,
        },
        {
          slug: 'circe-finished',
          bookSlug: 'circe',
          type: 'book_finished',
          payload: {
            type: 'book_finished',
            startedAt: offsetTime(baseMs, -20 * DAY_MS),
            finishedAt: offsetTime(baseMs, -11 * DAY_MS),
            pageCount: 393,
          },
          note: 'Luminous from the first chapter to the last.',
          daysAgo: 11,
        },
        {
          slug: 'blade-itself-added',
          bookSlug: 'blade-itself',
          type: 'book_added',
          payload: {
            type: 'book_added',
            caseName: 'Tall Oak Case',
            shelfName: 'Epic Fantasy',
          },
          note: 'Starting First Law once I finish Broken Earth.',
          daysAgo: 2,
        },
      ],
    },

    // 6. kenji_design — Typography, industrial design, Japanese fiction
    {
      handle: 'kenji_design',
      displayName: 'Kenji Takahashi',
      bio: 'Typography, industrial design, and quiet Japanese novels.',
      joinedDaysAgo: 48,
      libraryName: 'Studio Shelves',
      cases: [
        {
          slug: 'studio',
          name: 'Studio Shelf',
          shelves: [
            { slug: 'design', name: 'Design & Type' },
            { slug: 'fiction', name: 'Japanese Fiction' },
          ],
        },
      ],
      books: [
        {
          slug: 'design-everyday-things',
          title: 'The Design of Everyday Things',
          authors: ['Don Norman'],
          publishedYear: 2013,
          pageCount: 368,
          isbn10: '0465050654',
          caseSlug: 'studio',
          shelfSlug: 'design',
          position: 1,
          reading: finished(baseMs, 42, 34),
          addedDaysAgo: 47,
        },
        {
          slug: 'elements-typographic-style',
          title: 'The Elements of Typographic Style',
          authors: ['Robert Bringhurst'],
          publishedYear: 2012,
          pageCount: 398,
          isbn10: '0881792128',
          caseSlug: 'studio',
          shelfSlug: 'design',
          position: 2,
          reading: reading(baseMs, 145, 398, 12, 2),
          addedDaysAgo: 45,
        },
        {
          slug: 'grid-systems',
          title: 'Grid Systems in Graphic Design',
          authors: ['Josef Müller-Brockmann'],
          publishedYear: 1996,
          pageCount: 176,
          isbn10: '3721201450',
          caseSlug: 'studio',
          shelfSlug: 'design',
          position: 3,
          reading: finished(baseMs, 26, 20),
          addedDaysAgo: 38,
        },
        {
          slug: 'ways-of-seeing',
          title: 'Ways of Seeing',
          authors: ['John Berger'],
          publishedYear: 1972,
          pageCount: 176,
          isbn10: '0140135154',
          caseSlug: 'studio',
          shelfSlug: 'design',
          position: 4,
          reading: finished(baseMs, 16, 13),
          addedDaysAgo: 29,
        },
        {
          slug: 'norwegian-wood',
          title: 'Norwegian Wood',
          authors: ['Haruki Murakami'],
          publishedYear: 1987,
          pageCount: 296,
          isbn10: '0375704027',
          caseSlug: 'studio',
          shelfSlug: 'fiction',
          position: 1,
          reading: finished(baseMs, 35, 25),
          addedDaysAgo: 44,
        },
        {
          slug: 'kafka-on-the-shore',
          title: 'Kafka on the Shore',
          authors: ['Haruki Murakami'],
          publishedYear: 2002,
          pageCount: 467,
          isbn10: '1400079276',
          caseSlug: 'studio',
          shelfSlug: 'fiction',
          position: 2,
          reading: readingPct(baseMs, 55, 10, 3),
          addedDaysAgo: 24,
        },
        {
          slug: 'before-the-coffee-gets-cold',
          title: 'Before the Coffee Gets Cold',
          authors: ['Toshikazu Kawaguchi'],
          publishedYear: 2015,
          pageCount: 213,
          isbn10: '1335430997',
          caseSlug: 'studio',
          shelfSlug: 'fiction',
          position: 3,
          reading: unread(),
          addedDaysAgo: 11,
        },
        {
          slug: 'the-memory-police',
          title: 'The Memory Police',
          authors: ['Yoko Ogawa'],
          publishedYear: 1994,
          pageCount: 274,
          isbn10: '1101870605',
          caseSlug: 'studio',
          shelfSlug: 'fiction',
          position: 4,
          reading: unread(),
          addedDaysAgo: 5,
        },
      ],
      posts: [
        {
          slug: 'bringhurst-progress',
          bookSlug: 'elements-typographic-style',
          type: 'reading_progress',
          payload: {
            type: 'reading_progress',
            from: { unit: 'page', current: 96, total: 398 },
            to: { unit: 'page', current: 145, total: 398 },
            deltaPages: 49,
            deltaPct: 12,
          },
          note: 'Reading Bringhurst slowly with a notebook nearby. Proportions and page grids click immediately.',
          daysAgo: 2,
        },
        {
          slug: 'ways-of-seeing-finished',
          bookSlug: 'ways-of-seeing',
          type: 'book_finished',
          payload: {
            type: 'book_finished',
            startedAt: offsetTime(baseMs, -16 * DAY_MS),
            finishedAt: offsetTime(baseMs, -13 * DAY_MS),
            pageCount: 176,
          },
          note: 'Still sharp fifty years later.',
          daysAgo: 13,
        },
        {
          slug: 'kafka-started',
          bookSlug: 'kafka-on-the-shore',
          type: 'book_started',
          payload: { type: 'book_started', fromStatus: 'unread' },
          note: null,
          daysAgo: 10,
        },
      ],
    },

    // 7. hannah_pages — Mysteries, psychological thrillers, crime fiction
    {
      handle: 'hannah_pages',
      displayName: 'Hannah Kowalski',
      bio: 'Whodunits, locked-room mysteries, and rainy Sunday thrillers.',
      joinedDaysAgo: 46,
      libraryName: 'Hannah’s Bookcase',
      cases: [
        {
          slug: 'hallway',
          name: 'Hallway Case',
          shelves: [
            { slug: 'mysteries', name: 'Mysteries & Thrillers' },
            { slug: 'christie', name: 'Classic Crime' },
          ],
        },
      ],
      books: [
        {
          slug: 'gone-girl',
          title: 'Gone Girl',
          authors: ['Gillian Flynn'],
          publishedYear: 2012,
          pageCount: 419,
          isbn10: '0307588378',
          caseSlug: 'hallway',
          shelfSlug: 'mysteries',
          position: 1,
          reading: finished(baseMs, 38, 31),
          addedDaysAgo: 45,
        },
        {
          slug: 'sharp-objects',
          title: 'Sharp Objects',
          authors: ['Gillian Flynn'],
          publishedYear: 2006,
          pageCount: 254,
          isbn10: '0307341550',
          caseSlug: 'hallway',
          shelfSlug: 'mysteries',
          position: 2,
          reading: finished(baseMs, 24, 18),
          addedDaysAgo: 38,
        },
        {
          slug: 'silent-patient',
          title: 'The Silent Patient',
          authors: ['Alex Michaelides'],
          publishedYear: 2019,
          pageCount: 325,
          isbn10: '1250301696',
          caseSlug: 'hallway',
          shelfSlug: 'mysteries',
          position: 3,
          reading: finished(baseMs, 15, 8),
          addedDaysAgo: 28,
        },
        {
          slug: 'thursday-murder-club',
          title: 'The Thursday Murder Club',
          authors: ['Richard Osman'],
          publishedYear: 2020,
          pageCount: 368,
          isbn10: '1984880985',
          caseSlug: 'hallway',
          shelfSlug: 'mysteries',
          position: 4,
          reading: reading(baseMs, 244, 368, 5, 1),
          addedDaysAgo: 18,
        },
        {
          slug: 'and-then-there-were-none',
          title: 'And Then There Were None',
          authors: ['Agatha Christie'],
          publishedYear: 1939,
          pageCount: 264,
          isbn10: '0062073486',
          caseSlug: 'hallway',
          shelfSlug: 'christie',
          position: 1,
          reading: finished(baseMs, 42, 36),
          addedDaysAgo: 44,
        },
        {
          slug: 'roger-ackroyd',
          title: 'The Murder of Roger Ackroyd',
          authors: ['Agatha Christie'],
          publishedYear: 1926,
          pageCount: 288,
          isbn10: '0062073567',
          caseSlug: 'hallway',
          shelfSlug: 'christie',
          position: 2,
          reading: unread(),
          addedDaysAgo: 16,
        },
        {
          slug: 'in-the-woods',
          title: 'In the Woods',
          authors: ['Tana French'],
          publishedYear: 2007,
          pageCount: 429,
          isbn10: '0143113496',
          caseSlug: 'hallway',
          shelfSlug: 'mysteries',
          position: 5,
          reading: unread(),
          addedDaysAgo: 7,
        },
        {
          slug: 'girl-with-dragon-tattoo',
          title: 'The Girl with the Dragon Tattoo',
          authors: ['Stieg Larsson'],
          publishedYear: 2005,
          pageCount: 465,
          isbn10: '0307454541',
          caseSlug: 'hallway',
          shelfSlug: 'mysteries',
          position: 6,
          reading: unread(),
          addedDaysAgo: 3,
        },
      ],
      posts: [
        {
          slug: 'thursday-progress',
          bookSlug: 'thursday-murder-club',
          type: 'reading_progress',
          payload: {
            type: 'reading_progress',
            from: { unit: 'page', current: 160, total: 368 },
            to: { unit: 'page', current: 244, total: 368 },
            deltaPages: 84,
            deltaPct: 23,
          },
          note: 'Cozy, sharp, and genuinely funny. Elizabeth is my favorite character this year.',
          daysAgo: 1,
        },
        {
          slug: 'silent-patient-finished',
          bookSlug: 'silent-patient',
          type: 'book_finished',
          payload: {
            type: 'book_finished',
            startedAt: offsetTime(baseMs, -15 * DAY_MS),
            finishedAt: offsetTime(baseMs, -8 * DAY_MS),
            pageCount: 325,
          },
          note: 'Did not see that journal twist coming at all.',
          daysAgo: 8,
        },
        {
          slug: 'dragon-tattoo-added',
          bookSlug: 'girl-with-dragon-tattoo',
          type: 'book_added',
          payload: {
            type: 'book_added',
            caseName: 'Hallway Case',
            shelfName: 'Mysteries & Thrillers',
          },
          note: null,
          daysAgo: 3,
        },
      ],
    },

    // 8. omar_nonfiction — Popular science, psychology, habits
    {
      handle: 'omar_nonfiction',
      displayName: 'Omar Al-Mansoor',
      bio: 'Behavioral economics, cognitive science, and long-form journalism.',
      joinedDaysAgo: 44,
      libraryName: 'Omar’s Library',
      cases: [
        {
          slug: 'main',
          name: 'Main Bookcase',
          shelves: [
            { slug: 'psychology', name: 'Mind & Behavior' },
            { slug: 'science', name: 'Science & Tech' },
          ],
        },
      ],
      books: [
        {
          slug: 'thinking-fast-and-slow',
          title: 'Thinking, Fast and Slow',
          authors: ['Daniel Kahneman'],
          publishedYear: 2011,
          pageCount: 499,
          isbn10: '0374533555',
          caseSlug: 'main',
          shelfSlug: 'psychology',
          position: 1,
          reading: finished(baseMs, 39, 24),
          addedDaysAgo: 43,
        },
        {
          slug: 'atomic-habits',
          title: 'Atomic Habits',
          authors: ['James Clear'],
          publishedYear: 2018,
          pageCount: 320,
          isbn10: '0735211299',
          caseSlug: 'main',
          shelfSlug: 'psychology',
          position: 2,
          reading: finished(baseMs, 29, 21),
          addedDaysAgo: 41,
        },
        {
          slug: 'range',
          title: 'Range',
          authors: ['David Epstein'],
          publishedYear: 2019,
          pageCount: 352,
          isbn10: '0735214484',
          caseSlug: 'main',
          shelfSlug: 'psychology',
          position: 3,
          reading: reading(baseMs, 175, 352, 6, 2),
          addedDaysAgo: 20,
        },
        {
          slug: 'behaved',
          title: 'Behave',
          authors: ['Robert M. Sapolsky'],
          publishedYear: 2017,
          pageCount: 790,
          isbn10: '1594205078',
          caseSlug: 'main',
          shelfSlug: 'science',
          position: 1,
          reading: unread(),
          addedDaysAgo: 15,
        },
        {
          slug: 'gene',
          title: 'The Gene: An Intimate History',
          authors: ['Siddhartha Mukherjee'],
          publishedYear: 2016,
          pageCount: 592,
          isbn10: '147673352X',
          caseSlug: 'main',
          shelfSlug: 'science',
          position: 2,
          reading: finished(baseMs, 34, 14),
          addedDaysAgo: 37,
        },
        {
          slug: 'cosmos',
          title: 'Cosmos',
          authors: ['Carl Sagan'],
          publishedYear: 1980,
          pageCount: 365,
          isbn10: '0345539435',
          caseSlug: 'main',
          shelfSlug: 'science',
          position: 3,
          reading: finished(baseMs, 42, 33),
          addedDaysAgo: 43,
        },
        {
          slug: 'bad-blood',
          title: 'Bad Blood',
          authors: ['John Carreyrou'],
          publishedYear: 2018,
          pageCount: 339,
          isbn10: '152473165X',
          caseSlug: 'main',
          shelfSlug: 'science',
          position: 4,
          reading: finished(baseMs, 12, 6),
          addedDaysAgo: 25,
        },
        {
          slug: 'nudge',
          title: 'Nudge',
          authors: ['Richard H. Thaler', 'Cass R. Sunstein'],
          publishedYear: 2008,
          pageCount: 293,
          isbn10: '014311526X',
          caseSlug: null,
          shelfSlug: null,
          position: null,
          reading: unread(),
          addedDaysAgo: 5,
        },
      ],
      posts: [
        {
          slug: 'range-progress',
          bookSlug: 'range',
          type: 'reading_progress',
          payload: {
            type: 'reading_progress',
            from: { unit: 'page', current: 112, total: 352 },
            to: { unit: 'page', current: 175, total: 352 },
            deltaPages: 63,
            deltaPct: 18,
          },
          note: 'The chapters on lateral thinking and "wicked" learning environments are great.',
          daysAgo: 2,
        },
        {
          slug: 'bad-blood-finished',
          bookSlug: 'bad-blood',
          type: 'book_finished',
          payload: {
            type: 'book_finished',
            startedAt: offsetTime(baseMs, -12 * DAY_MS),
            finishedAt: offsetTime(baseMs, -6 * DAY_MS),
            pageCount: 339,
          },
          note: 'Could not put this down. Incredible investigative reporting.',
          daysAgo: 6,
        },
        {
          slug: 'gene-finished',
          bookSlug: 'gene',
          type: 'book_finished',
          payload: {
            type: 'book_finished',
            startedAt: offsetTime(baseMs, -34 * DAY_MS),
            finishedAt: offsetTime(baseMs, -14 * DAY_MS),
            pageCount: 592,
          },
          note: 'Mukherjee makes complex genetics feel deeply human.',
          daysAgo: 14,
        },
      ],
    },

    // 9. sofia_classics — Classic literature, Russian novels, Mediterranean fiction
    {
      handle: 'sofia_classics',
      displayName: 'Sofia Conti',
      bio: '19th-century novels, penguin paperbacks, and Mediterranean stories.',
      joinedDaysAgo: 42,
      libraryName: 'Sofia’s Library',
      cases: [
        {
          slug: 'library',
          name: 'Drawing Room',
          shelves: [
            { slug: 'russian', name: 'Russian Classics' },
            { slug: 'modern', name: 'Modern Classics' },
          ],
        },
      ],
      books: [
        {
          slug: 'anna-karenina',
          title: 'Anna Karenina',
          authors: ['Leo Tolstoy'],
          publishedYear: 1878,
          pageCount: 864,
          isbn10: '0143035002',
          caseSlug: 'library',
          shelfSlug: 'russian',
          position: 1,
          reading: reading(baseMs, 512, 864, 24, 1),
          addedDaysAgo: 40,
        },
        {
          slug: 'crime-and-punishment',
          title: 'Crime and Punishment',
          authors: ['Fyodor Dostoevsky'],
          publishedYear: 1866,
          pageCount: 527,
          isbn10: '0143058142',
          caseSlug: 'library',
          shelfSlug: 'russian',
          position: 2,
          reading: finished(baseMs, 38, 26),
          addedDaysAgo: 41,
        },
        {
          slug: 'master-and-margarita',
          title: 'The Master and Margarita',
          authors: ['Mikhail Bulgakov'],
          publishedYear: 1967,
          pageCount: 412,
          isbn10: '0143108271',
          caseSlug: 'library',
          shelfSlug: 'russian',
          position: 3,
          reading: unread(),
          addedDaysAgo: 17,
        },
        {
          slug: 'invisible-cities',
          title: 'Invisible Cities',
          authors: ['Italo Calvino'],
          publishedYear: 1972,
          pageCount: 165,
          isbn10: '0156453800',
          caseSlug: 'library',
          shelfSlug: 'modern',
          position: 1,
          reading: finished(baseMs, 16, 11),
          addedDaysAgo: 32,
        },
        {
          slug: 'the-stranger',
          title: 'The Stranger',
          authors: ['Albert Camus'],
          publishedYear: 1942,
          pageCount: 123,
          isbn10: '0679720200',
          caseSlug: 'library',
          shelfSlug: 'modern',
          position: 2,
          reading: finished(baseMs, 29, 25),
          addedDaysAgo: 36,
        },
        {
          slug: 'east-of-eden',
          title: 'East of Eden',
          authors: ['John Steinbeck'],
          publishedYear: 1952,
          pageCount: 601,
          isbn10: '0140186395',
          caseSlug: 'library',
          shelfSlug: 'modern',
          position: 3,
          reading: finished(baseMs, 39, 19),
          addedDaysAgo: 41,
        },
        {
          slug: 'meditations',
          title: 'Meditations',
          authors: ['Marcus Aurelius'],
          publishedYear: 2002,
          pageCount: 254,
          isbn10: '0812968255',
          caseSlug: 'library',
          shelfSlug: 'modern',
          position: 4,
          reading: readingPct(baseMs, 60, 15, 4),
          addedDaysAgo: 28,
        },
        {
          slug: 'one-hundred-years',
          title: 'One Hundred Years of Solitude',
          authors: ['Gabriel García Márquez'],
          publishedYear: 1967,
          pageCount: 417,
          isbn10: '0060883286',
          caseSlug: 'library',
          shelfSlug: 'modern',
          position: 5,
          reading: unread(),
          addedDaysAgo: 6,
        },
      ],
      posts: [
        {
          slug: 'anna-progress',
          bookSlug: 'anna-karenina',
          type: 'reading_progress',
          payload: {
            type: 'reading_progress',
            from: { unit: 'page', current: 430, total: 864 },
            to: { unit: 'page', current: 512, total: 864 },
            deltaPages: 82,
            deltaPct: 9,
          },
          note: 'Levin mowing hay with the peasants is unexpectedly one of my favorite sequences in literature.',
          daysAgo: 1,
        },
        {
          slug: 'calvino-finished',
          bookSlug: 'invisible-cities',
          type: 'book_finished',
          payload: {
            type: 'book_finished',
            startedAt: offsetTime(baseMs, -16 * DAY_MS),
            finishedAt: offsetTime(baseMs, -11 * DAY_MS),
            pageCount: 165,
          },
          note: 'Every paragraph feels like a miniature painting.',
          daysAgo: 11,
        },
        {
          slug: 'solitude-added',
          bookSlug: 'one-hundred-years',
          type: 'book_added',
          payload: {
            type: 'book_added',
            caseName: 'Drawing Room',
            shelfName: 'Modern Classics',
          },
          note: null,
          daysAgo: 6,
        },
      ],
    },

    // 10. liam_trails — Nature writing, mountaineering, adventure memoirs
    {
      handle: 'liam_trails',
      displayName: 'Liam MacAllister',
      bio: 'Mountain memoirs, trail maps, and natural history.',
      joinedDaysAgo: 40,
      libraryName: 'Basecamp Shelves',
      cases: [
        {
          slug: 'cabin',
          name: 'Cabin Shelf',
          shelves: [
            { slug: 'mountains', name: 'Mountains & Sea' },
            { slug: 'natural', name: 'Natural History' },
          ],
        },
      ],
      books: [
        {
          slug: 'into-thin-air',
          title: 'Into Thin Air',
          authors: ['Jon Krakauer'],
          publishedYear: 1997,
          pageCount: 332,
          isbn10: '0385494785',
          caseSlug: 'cabin',
          shelfSlug: 'mountains',
          position: 1,
          reading: finished(baseMs, 33, 27),
          addedDaysAgo: 39,
        },
        {
          slug: 'into-the-wild',
          title: 'Into the Wild',
          authors: ['Jon Krakauer'],
          publishedYear: 1996,
          pageCount: 207,
          isbn10: '0385486804',
          caseSlug: 'cabin',
          shelfSlug: 'mountains',
          position: 2,
          reading: finished(baseMs, 24, 20),
          addedDaysAgo: 36,
        },
        {
          slug: 'wild',
          title: 'Wild',
          authors: ['Cheryl Strayed'],
          publishedYear: 2012,
          pageCount: 315,
          isbn10: '0307476073',
          caseSlug: 'cabin',
          shelfSlug: 'mountains',
          position: 3,
          reading: finished(baseMs, 14, 7),
          addedDaysAgo: 25,
        },
        {
          slug: 'braiding-sweetgrass',
          title: 'Braiding Sweetgrass',
          authors: ['Robin Wall Kimmerer'],
          publishedYear: 2013,
          pageCount: 391,
          isbn10: '1571313567',
          caseSlug: 'cabin',
          shelfSlug: 'natural',
          position: 1,
          reading: reading(baseMs, 224, 391, 9, 2),
          addedDaysAgo: 30,
        },
        {
          slug: 'under-the-sea-wind',
          title: 'Silent Spring',
          authors: ['Rachel Carson'],
          publishedYear: 1962,
          pageCount: 368,
          isbn10: '0618249060',
          caseSlug: 'cabin',
          shelfSlug: 'natural',
          position: 2,
          reading: unread(),
          addedDaysAgo: 18,
        },
        {
          slug: 'entangled-life',
          title: 'Entangled Life',
          authors: ['Merlin Sheldrake'],
          publishedYear: 2020,
          pageCount: 352,
          isbn10: '0525510311',
          caseSlug: 'cabin',
          shelfSlug: 'natural',
          position: 3,
          reading: finished(baseMs, 37, 29),
          addedDaysAgo: 38,
        },
        {
          slug: 'desert-solitaire',
          title: 'Desert Solitaire',
          authors: ['Edward Abbey'],
          publishedYear: 1968,
          pageCount: 337,
          isbn10: '0345326490',
          caseSlug: 'cabin',
          shelfSlug: 'natural',
          position: 4,
          reading: unread(),
          addedDaysAgo: 10,
        },
        {
          slug: 'touching-the-void',
          title: 'Touching the Void',
          authors: ['Joe Simpson'],
          publishedYear: 1988,
          pageCount: 218,
          isbn10: '0060730552',
          caseSlug: 'cabin',
          shelfSlug: 'mountains',
          position: 4,
          reading: unread(),
          addedDaysAgo: 4,
        },
      ],
      posts: [
        {
          slug: 'sweetgrass-progress',
          bookSlug: 'braiding-sweetgrass',
          type: 'reading_progress',
          payload: {
            type: 'reading_progress',
            from: { unit: 'page', current: 145, total: 391 },
            to: { unit: 'page', current: 224, total: 391 },
            deltaPages: 79,
            deltaPct: 20,
          },
          note: 'Makes you notice every moss and maple tree on a morning walk.',
          daysAgo: 2,
        },
        {
          slug: 'wild-finished',
          bookSlug: 'wild',
          type: 'book_finished',
          payload: {
            type: 'book_finished',
            startedAt: offsetTime(baseMs, -14 * DAY_MS),
            finishedAt: offsetTime(baseMs, -7 * DAY_MS),
            pageCount: 315,
          },
          note: 'Honest, gritty, and full of love for the PCT.',
          daysAgo: 7,
        },
        {
          slug: 'touching-void-added',
          bookSlug: 'touching-the-void',
          type: 'book_added',
          payload: {
            type: 'book_added',
            caseName: 'Cabin Shelf',
            shelfName: 'Mountains & Sea',
          },
          note: null,
          daysAgo: 4,
        },
      ],
    },

    // 11. nina_kitchen — Food writing, culinary memoirs, short stories
    {
      handle: 'nina_kitchen',
      displayName: 'Nina Alvarez',
      bio: 'Culinary memoirs, stained cookbooks, and short stories.',
      joinedDaysAgo: 38,
      libraryName: 'Kitchen & Living',
      cases: [
        {
          slug: 'pantry',
          name: 'Kitchen Counter',
          shelves: [
            { slug: 'food', name: 'Food & Cooking' },
            { slug: 'memoirs', name: 'Memoirs & Stories' },
          ],
        },
      ],
      books: [
        {
          slug: 'salt-fat-acid-heat',
          title: 'Salt, Fat, Acid, Heat',
          authors: ['Samin Nosrat'],
          publishedYear: 2017,
          pageCount: 480,
          isbn10: '1476753830',
          caseSlug: 'pantry',
          shelfSlug: 'food',
          position: 1,
          reading: finished(baseMs, 35, 22),
          addedDaysAgo: 37,
        },
        {
          slug: 'kitchen-confidential',
          title: 'Kitchen Confidential',
          authors: ['Anthony Bourdain'],
          publishedYear: 2000,
          pageCount: 312,
          isbn10: '0060899220',
          caseSlug: 'pantry',
          shelfSlug: 'memoirs',
          position: 1,
          reading: finished(baseMs, 26, 17),
          addedDaysAgo: 35,
        },
        {
          slug: 'taste',
          title: 'Taste: My Life Through Food',
          authors: ['Stanley Tucci'],
          publishedYear: 2021,
          pageCount: 291,
          isbn10: '1982168013',
          caseSlug: 'pantry',
          shelfSlug: 'memoirs',
          position: 2,
          reading: reading(baseMs, 180, 291, 5, 1),
          addedDaysAgo: 20,
        },
        {
          slug: 'heat',
          title: 'Heat',
          authors: ['Bill Buford'],
          publishedYear: 2006,
          pageCount: 318,
          isbn10: '1400034477',
          caseSlug: 'pantry',
          shelfSlug: 'memoirs',
          position: 3,
          reading: unread(),
          addedDaysAgo: 12,
        },
        {
          slug: 'food-lab',
          title: 'The Food Lab',
          authors: ['J. Kenji López-Alt'],
          publishedYear: 2015,
          pageCount: 958,
          isbn10: '0393081087',
          caseSlug: 'pantry',
          shelfSlug: 'food',
          position: 2,
          reading: readingPct(baseMs, 35, 19, 4),
          addedDaysAgo: 32,
        },
        {
          slug: 'my-life-in-france',
          title: 'My Life in France',
          authors: ['Julia Child', 'Alex Prud’Homme'],
          publishedYear: 2006,
          pageCount: 317,
          isbn10: '0307277690',
          caseSlug: 'pantry',
          shelfSlug: 'memoirs',
          position: 4,
          reading: finished(baseMs, 15, 8),
          addedDaysAgo: 27,
        },
        {
          slug: 'tenth-of-december',
          title: 'Tenth of December',
          authors: ['George Saunders'],
          publishedYear: 2013,
          pageCount: 251,
          isbn10: '0812984250',
          caseSlug: 'pantry',
          shelfSlug: 'memoirs',
          position: 5,
          reading: unread(),
          addedDaysAgo: 9,
        },
        {
          slug: 'blood-bones-butter',
          title: 'Blood, Bones & Butter',
          authors: ['Gabrielle Hamilton'],
          publishedYear: 2011,
          pageCount: 290,
          isbn10: '140006872X',
          caseSlug: null,
          shelfSlug: null,
          position: null,
          reading: unread(),
          addedDaysAgo: 4,
        },
      ],
      posts: [
        {
          slug: 'taste-progress',
          bookSlug: 'taste',
          type: 'reading_progress',
          payload: {
            type: 'reading_progress',
            from: { unit: 'page', current: 95, total: 291 },
            to: { unit: 'page', current: 180, total: 291 },
            deltaPages: 85,
            deltaPct: 29,
          },
          note: 'Warning: do not read Stanley Tucci while hungry.',
          daysAgo: 1,
        },
        {
          slug: 'julia-finished',
          bookSlug: 'my-life-in-france',
          type: 'book_finished',
          payload: {
            type: 'book_finished',
            startedAt: offsetTime(baseMs, -15 * DAY_MS),
            finishedAt: offsetTime(baseMs, -8 * DAY_MS),
            pageCount: 317,
          },
          note: 'Pure joy and butter from start to finish.',
          daysAgo: 8,
        },
        {
          slug: 'kitchen-conf-finished',
          bookSlug: 'kitchen-confidential',
          type: 'book_finished',
          payload: {
            type: 'book_finished',
            startedAt: offsetTime(baseMs, -26 * DAY_MS),
            finishedAt: offsetTime(baseMs, -17 * DAY_MS),
            pageCount: 312,
          },
          note: 'Still unmatched voice.',
          daysAgo: 17,
        },
      ],
    },

    // 12. graham_scifi — Hard sci-fi, space opera, cyberpunk classics
    {
      handle: 'graham_scifi',
      displayName: 'Graham Holloway',
      bio: 'Hard sci-fi, orbital mechanics, and worn paperbacks from the 80s.',
      joinedDaysAgo: 36,
      libraryName: 'Graham’s Archive',
      cases: [
        {
          slug: 'archive',
          name: 'Sci-Fi Wall',
          shelves: [
            { slug: 'space', name: 'Space Opera & Hard SF' },
            { slug: 'cyberpunk', name: 'Cyberpunk & Classics' },
          ],
        },
      ],
      books: [
        {
          slug: 'project-hail-mary',
          title: 'Project Hail Mary',
          authors: ['Andy Weir'],
          publishedYear: 2021,
          pageCount: 496,
          isbn10: '0593135202',
          caseSlug: 'archive',
          shelfSlug: 'space',
          position: 1,
          reading: finished(baseMs, 33, 21),
          addedDaysAgo: 35,
        },
        {
          slug: 'the-martian',
          title: 'The Martian',
          authors: ['Andy Weir'],
          publishedYear: 2014,
          pageCount: 387,
          isbn10: '0553418025',
          caseSlug: 'archive',
          shelfSlug: 'space',
          position: 2,
          reading: finished(baseMs, 28, 22),
          addedDaysAgo: 34,
        },
        {
          slug: 'dune',
          title: 'Dune',
          authors: ['Frank Herbert'],
          publishedYear: 1965,
          pageCount: 688,
          isbn10: '0441172717',
          caseSlug: 'archive',
          shelfSlug: 'space',
          position: 3,
          reading: finished(baseMs, 35, 16),
          addedDaysAgo: 35,
        },
        {
          slug: 'leviathan-wakes',
          title: 'Leviathan Wakes',
          authors: ['James S. A. Corey'],
          publishedYear: 2011,
          pageCount: 561,
          isbn10: '0316129089',
          caseSlug: 'archive',
          shelfSlug: 'space',
          position: 4,
          reading: reading(baseMs, 310, 561, 7, 1),
          addedDaysAgo: 20,
        },
        {
          slug: 'three-body-problem',
          title: 'The Three-Body Problem',
          authors: ['Cixin Liu'],
          publishedYear: 2008,
          pageCount: 400,
          isbn10: '0765382032',
          caseSlug: 'archive',
          shelfSlug: 'space',
          position: 5,
          reading: unread(),
          addedDaysAgo: 13,
        },
        {
          slug: 'neuromancer',
          title: 'Neuromancer',
          authors: ['William Gibson'],
          publishedYear: 1984,
          pageCount: 271,
          isbn10: '0441569595',
          caseSlug: 'archive',
          shelfSlug: 'cyberpunk',
          position: 1,
          reading: finished(baseMs, 14, 9),
          addedDaysAgo: 26,
        },
        {
          slug: 'snow-crash',
          title: 'Snow Crash',
          authors: ['Neal Stephenson'],
          publishedYear: 1992,
          pageCount: 470,
          isbn10: '0553380958',
          caseSlug: 'archive',
          shelfSlug: 'cyberpunk',
          position: 2,
          reading: unread(),
          addedDaysAgo: 8,
        },
        {
          slug: 'hyperion',
          title: 'Hyperion',
          authors: ['Dan Simmons'],
          publishedYear: 1989,
          pageCount: 482,
          isbn10: '0553283685',
          caseSlug: 'archive',
          shelfSlug: 'cyberpunk',
          position: 3,
          reading: unread(),
          addedDaysAgo: 3,
        },
      ],
      posts: [
        {
          slug: 'leviathan-progress',
          bookSlug: 'leviathan-wakes',
          type: 'reading_progress',
          payload: {
            type: 'reading_progress',
            from: { unit: 'page', current: 220, total: 561 },
            to: { unit: 'page', current: 310, total: 561 },
            deltaPages: 90,
            deltaPct: 16,
          },
          note: 'Eros station just went sideways. Love how grounded the ship physics are.',
          daysAgo: 1,
        },
        {
          slug: 'neuromancer-finished',
          bookSlug: 'neuromancer',
          type: 'book_finished',
          payload: {
            type: 'book_finished',
            startedAt: offsetTime(baseMs, -14 * DAY_MS),
            finishedAt: offsetTime(baseMs, -9 * DAY_MS),
            pageCount: 271,
          },
          note: 'The sky above the port was the color of television, tuned to a dead channel.',
          daysAgo: 9,
        },
        {
          slug: 'hyperion-added',
          bookSlug: 'hyperion',
          type: 'book_added',
          payload: {
            type: 'book_added',
            caseName: 'Sci-Fi Wall',
            shelfName: 'Cyberpunk & Classics',
          },
          note: null,
          daysAgo: 3,
        },
      ],
    },
  ];
}

const INTER_BOT_FOLLOW_PAIRS: ReadonlyArray<readonly [string, string]> = [
  ['maren_reads', 'claire_paperbacks'],
  ['maren_reads', 'priya_shelves'],
  ['maren_reads', 'graham_scifi'],
  ['maren_reads', 'kenji_design'],
  ['devon_stack', 'graham_scifi'],
  ['devon_stack', 'hannah_pages'],
  ['devon_stack', 'omar_nonfiction'],
  ['devon_stack', 'kenji_design'],
  ['claire_paperbacks', 'maren_reads'],
  ['claire_paperbacks', 'sofia_classics'],
  ['claire_paperbacks', 'nina_kitchen'],
  ['claire_paperbacks', 'kenji_design'],
  ['tomas_history', 'omar_nonfiction'],
  ['tomas_history', 'sofia_classics'],
  ['tomas_history', 'liam_trails'],
  ['priya_shelves', 'maren_reads'],
  ['priya_shelves', 'graham_scifi'],
  ['priya_shelves', 'sofia_classics'],
  ['kenji_design', 'claire_paperbacks'],
  ['kenji_design', 'devon_stack'],
  ['kenji_design', 'maren_reads'],
  ['hannah_pages', 'devon_stack'],
  ['hannah_pages', 'claire_paperbacks'],
  ['hannah_pages', 'nina_kitchen'],
  ['omar_nonfiction', 'tomas_history'],
  ['omar_nonfiction', 'devon_stack'],
  ['omar_nonfiction', 'liam_trails'],
  ['sofia_classics', 'claire_paperbacks'],
  ['sofia_classics', 'tomas_history'],
  ['sofia_classics', 'maren_reads'],
  ['liam_trails', 'tomas_history'],
  ['liam_trails', 'omar_nonfiction'],
  ['liam_trails', 'nina_kitchen'],
  ['nina_kitchen', 'claire_paperbacks'],
  ['nina_kitchen', 'hannah_pages'],
  ['nina_kitchen', 'liam_trails'],
  ['graham_scifi', 'maren_reads'],
  ['graham_scifi', 'devon_stack'],
  ['graham_scifi', 'priya_shelves'],
];

export function buildBotSeedDataset(now?: string): BotSeedDataset {
  const parsedMs = now ? Date.parse(now) : NaN;
  const baseMs = Number.isNaN(parsedMs) ? FALLBACK_BASE_TIME_MS : parsedMs;

  const specs = createPersonaSpecs(baseMs);
  const personas: BotPersonaDataset[] = specs.map((spec) => {
    const userId = `bot-user-${spec.handle}`;
    const libraryId = `bot-lib-${spec.handle}`;
    const joinedAt = offsetTime(baseMs, -spec.joinedDaysAgo * DAY_MS);
    const updatedAt = offsetTime(baseMs, -1 * HOUR_MS);

    const user: BotUserSeed = {
      id: userId,
      handle: spec.handle,
      displayName: spec.displayName,
      avatarUrl: null,
      bio: spec.bio,
      visibility: 'public',
      isBot: true,
      onboardedAt: joinedAt,
      createdAt: joinedAt,
      updatedAt,
    };

    const cases: BookCase[] = spec.cases.map((c, caseIndex) => {
      const caseId = `bot-case-${spec.handle}-${c.slug}`;
      return {
        id: caseId,
        name: c.name,
        order: caseIndex + 1,
        shelves: c.shelves.map((s, shelfIndex) => ({
          id: `bot-shelf-${spec.handle}-${s.slug}`,
          caseId,
          name: s.name,
          order: shelfIndex + 1,
        })),
      };
    });

    const books = spec.books.map((bookSpec) =>
      buildBook(spec.handle, baseMs, bookSpec),
    );
    const booksBySlug = new Map<string, LibraryBook>();
    for (let i = 0; i < spec.books.length; i += 1) {
      booksBySlug.set(spec.books[i]!.slug, books[i]!);
    }

    const library: Library = {
      id: libraryId,
      ownerId: userId,
      name: spec.libraryName,
      cases,
      books,
      createdAt: joinedAt,
      updatedAt,
    };

    const posts: BotPostSeed[] = spec.posts.map((postSpec) => {
      const book = booksBySlug.get(postSpec.bookSlug);
      if (!book) {
        throw new Error(
          `Unknown bookSlug "${postSpec.bookSlug}" in bot "${spec.handle}" post "${postSpec.slug}"`,
        );
      }
      const createdAt = offsetTime(
        baseMs,
        -postSpec.daysAgo * DAY_MS + (postSpec.hoursOffset ?? 0) * HOUR_MS,
      );
      return {
        id: `bot-post-${spec.handle}-${postSpec.slug}`,
        authorId: userId,
        type: postSpec.type,
        libraryId,
        libraryBookId: book.id,
        book: toSnapshot(book),
        payload: postSpec.payload,
        note: postSpec.note,
        visibility: 'inherit',
        clientSessionKey: null,
        createdAt,
        updatedAt: createdAt,
      };
    });

    return { user, library, posts };
  });

  const follows: BotFollowEdge[] = INTER_BOT_FOLLOW_PAIRS.map(
    ([followerHandle, followeeHandle], index) => {
      const ts = offsetTime(baseMs, -(30 - (index % 20)) * DAY_MS);
      return {
        followerId: `bot-user-${followerHandle}`,
        followeeId: `bot-user-${followeeHandle}`,
        createdAt: ts,
        respondedAt: ts,
      };
    },
  );

  return { personas, follows };
}
