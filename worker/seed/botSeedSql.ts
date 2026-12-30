import { buildBotSeedDataset, type BotPersonaDataset } from './botAccounts.ts';

export interface BotSeedBatch {
  readonly label: string;
  readonly sql: string;
  readonly statementCount: number;
}

function sqlString(value: string): string {
  return `'${value.replace(/'/g, "''")}'`;
}

function sqlNullableString(value: string | null | undefined): string {
  if (value === null || value === undefined) {
    return 'NULL';
  }
  return sqlString(value);
}

function sqlNullableInt(value: number | null | undefined): string {
  if (value === null || value === undefined) {
    return 'NULL';
  }
  if (!Number.isFinite(value)) {
    throw new Error(`Invalid integer value in bot seed SQL: ${String(value)}`);
  }
  return String(Math.trunc(value));
}

function buildPersonaStatements(persona: BotPersonaDataset): string[] {
  const { user, library, posts } = persona;
  const stmts: string[] = [];

  stmts.push(
    `INSERT INTO users (id, handle, display_name, avatar_url, bio, visibility, is_bot, onboarded_at, created_at, updated_at)
VALUES (${sqlString(user.id)}, ${sqlString(user.handle)}, ${sqlString(user.displayName)}, ${sqlNullableString(user.avatarUrl)}, ${sqlString(user.bio)}, ${sqlString(user.visibility)}, 1, ${sqlString(user.onboardedAt)}, ${sqlString(user.createdAt)}, ${sqlString(user.updatedAt)})
ON CONFLICT (id) DO UPDATE SET
  handle = excluded.handle,
  display_name = excluded.display_name,
  avatar_url = excluded.avatar_url,
  bio = excluded.bio,
  visibility = excluded.visibility,
  is_bot = 1,
  onboarded_at = excluded.onboarded_at,
  updated_at = excluded.updated_at;`,
  );

  stmts.push(
    `INSERT INTO libraries (id, owner_id, name, default_case_name, revision, created_at, updated_at)
VALUES (${sqlString(library.id)}, ${sqlString(library.ownerId)}, ${sqlString(library.name)}, ${sqlNullableString(library.defaultCaseName)}, 1, ${sqlString(library.createdAt)}, ${sqlString(library.updatedAt)})
ON CONFLICT (id) DO UPDATE SET
  name = excluded.name,
  default_case_name = excluded.default_case_name,
  updated_at = excluded.updated_at;`,
  );

  for (const bookCase of library.cases) {
    stmts.push(
      `INSERT INTO book_cases (id, library_id, name, sort_order, updated_at, deleted_at)
VALUES (${sqlString(bookCase.id)}, ${sqlString(library.id)}, ${sqlString(bookCase.name)}, ${sqlNullableInt(bookCase.order)}, ${sqlString(library.updatedAt)}, NULL)
ON CONFLICT (library_id, id) DO UPDATE SET
  name = excluded.name,
  sort_order = excluded.sort_order,
  updated_at = excluded.updated_at,
  deleted_at = NULL;`,
    );

    for (const shelf of bookCase.shelves) {
      stmts.push(
        `INSERT INTO shelves (id, library_id, case_id, name, sort_order, updated_at, deleted_at)
VALUES (${sqlString(shelf.id)}, ${sqlString(library.id)}, ${sqlString(bookCase.id)}, ${sqlString(shelf.name)}, ${sqlNullableInt(shelf.order)}, ${sqlString(library.updatedAt)}, NULL)
ON CONFLICT (library_id, id) DO UPDATE SET
  case_id = excluded.case_id,
  name = excluded.name,
  sort_order = excluded.sort_order,
  updated_at = excluded.updated_at,
  deleted_at = NULL;`,
      );
    }
  }

  for (const book of library.books) {
    const progressUnit = book.reading.progress?.unit ?? null;
    const progressValue =
      book.reading.progress?.unit === 'percentage'
        ? book.reading.progress.value
        : book.reading.progress?.unit === 'page'
          ? book.reading.progress.current
          : null;
    const progressTotal =
      book.reading.progress?.unit === 'page' ? book.reading.progress.total : null;

    stmts.push(
      `INSERT INTO library_books (
  id, library_id, isbn13, isbn10, title, authors_json, cover_url,
  published_year, page_count, case_id, shelf_id, position,
  reading_status, reading_progress_unit, reading_progress_value,
  reading_progress_total, reading_started_at, reading_finished_at,
  reading_updated_at, added_at, updated_at, deleted_at
)
VALUES (
  ${sqlString(book.id)}, ${sqlString(library.id)}, ${sqlNullableString(book.isbn13)}, ${sqlNullableString(book.isbn10)},
  ${sqlString(book.title)}, ${sqlString(JSON.stringify(book.authors))}, ${sqlNullableString(book.coverUrl)},
  ${sqlNullableInt(book.publishedYear)}, ${sqlNullableInt(book.pageCount)},
  ${sqlNullableString(book.placement?.caseId ?? null)}, ${sqlNullableString(book.placement?.shelfId ?? null)}, ${sqlNullableInt(book.placement?.position ?? null)},
  ${sqlString(book.reading.status)}, ${sqlNullableString(progressUnit)}, ${sqlNullableInt(progressValue)},
  ${sqlNullableInt(progressTotal)}, ${sqlNullableString(book.reading.startedAt)}, ${sqlNullableString(book.reading.finishedAt)},
  ${sqlNullableString(book.reading.updatedAt)}, ${sqlString(book.addedAt)}, ${sqlString(library.updatedAt)}, NULL
)
ON CONFLICT (library_id, id) DO UPDATE SET
  isbn13 = excluded.isbn13,
  isbn10 = excluded.isbn10,
  title = excluded.title,
  authors_json = excluded.authors_json,
  cover_url = excluded.cover_url,
  published_year = excluded.published_year,
  page_count = excluded.page_count,
  case_id = excluded.case_id,
  shelf_id = excluded.shelf_id,
  position = excluded.position,
  reading_status = excluded.reading_status,
  reading_progress_unit = excluded.reading_progress_unit,
  reading_progress_value = excluded.reading_progress_value,
  reading_progress_total = excluded.reading_progress_total,
  reading_started_at = excluded.reading_started_at,
  reading_finished_at = excluded.reading_finished_at,
  reading_updated_at = excluded.reading_updated_at,
  added_at = excluded.added_at,
  updated_at = excluded.updated_at,
  deleted_at = NULL;`,
    );
  }

  for (const post of posts) {
    stmts.push(
      `INSERT INTO posts (
  id, author_id, type, library_id, library_book_id,
  book_snapshot_json, payload_json, note, visibility,
  client_session_key, created_at, updated_at, deleted_at
)
VALUES (
  ${sqlString(post.id)}, ${sqlString(post.authorId)}, ${sqlString(post.type)},
  ${sqlString(post.libraryId)}, ${sqlString(post.libraryBookId)},
  ${sqlString(JSON.stringify(post.book))}, ${sqlString(JSON.stringify(post.payload))},
  ${sqlNullableString(post.note)}, ${sqlString(post.visibility)},
  ${sqlNullableString(post.clientSessionKey)}, ${sqlString(post.createdAt)}, ${sqlString(post.updatedAt)}, NULL
)
ON CONFLICT (id) DO UPDATE SET
  type = excluded.type,
  library_id = excluded.library_id,
  library_book_id = excluded.library_book_id,
  book_snapshot_json = excluded.book_snapshot_json,
  payload_json = excluded.payload_json,
  note = excluded.note,
  visibility = excluded.visibility,
  updated_at = excluded.updated_at,
  deleted_at = NULL;`,
    );
  }

  return stmts;
}

export function buildBotSeedBatches(now?: string): BotSeedBatch[] {
  const dataset = buildBotSeedDataset(now);
  const batches: BotSeedBatch[] = dataset.personas.map((persona) => {
    const stmts = buildPersonaStatements(persona);
    return {
      label: `bot:${persona.user.handle}`,
      sql: stmts.join('\n'),
      statementCount: stmts.length,
    };
  });

  if (dataset.follows.length > 0) {
    const followStmts = dataset.follows.map(
      (edge) =>
        `INSERT INTO follows (follower_id, followee_id, status, created_at, responded_at)
VALUES (${sqlString(edge.followerId)}, ${sqlString(edge.followeeId)}, 'accepted', ${sqlString(edge.createdAt)}, ${sqlString(edge.respondedAt)})
ON CONFLICT (follower_id, followee_id) DO NOTHING;`,
    );
    batches.push({
      label: 'bot:follows',
      sql: followStmts.join('\n'),
      statementCount: followStmts.length,
    });
  }

  return batches;
}

export function buildBotCleanSql(): string {
  return 'DELETE FROM users WHERE is_bot = 1;';
}
