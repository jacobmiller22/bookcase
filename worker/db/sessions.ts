import type { SessionRow } from './types';

export interface InsertSessionInput {
  readonly tokenHash: string;
  readonly userId: string;
  readonly expiresAt: string;
  readonly createdAt?: string;
  readonly lastSeenAt?: string;
  readonly userAgent?: string | null;
}

export interface TouchSessionInput {
  readonly lastSeenAt: string;
  readonly expiresAt?: string;
}

export async function insertSession(
  db: D1Database,
  input: InsertSessionInput,
): Promise<SessionRow> {
  const now = input.createdAt ?? new Date().toISOString();
  const lastSeenAt = input.lastSeenAt ?? now;
  const userAgent = input.userAgent ?? null;

  await db
    .prepare(
      `INSERT INTO sessions (token_hash, user_id, expires_at, created_at, last_seen_at, user_agent)
       VALUES (?, ?, ?, ?, ?, ?)`,
    )
    .bind(input.tokenHash, input.userId, input.expiresAt, now, lastSeenAt, userAgent)
    .run();

  return {
    token_hash: input.tokenHash,
    user_id: input.userId,
    expires_at: input.expiresAt,
    created_at: now,
    last_seen_at: lastSeenAt,
    user_agent: userAgent,
  };
}

export async function findSessionByTokenHash(
  db: D1Database,
  tokenHash: string,
): Promise<SessionRow | null> {
  const row = await db
    .prepare('SELECT * FROM sessions WHERE token_hash = ? LIMIT 1')
    .bind(tokenHash)
    .first<SessionRow>();
  return row ?? null;
}

export async function touchSession(
  db: D1Database,
  tokenHash: string,
  input: TouchSessionInput,
): Promise<boolean> {
  const result =
    input.expiresAt !== undefined
      ? await db
          .prepare('UPDATE sessions SET last_seen_at = ?, expires_at = ? WHERE token_hash = ?')
          .bind(input.lastSeenAt, input.expiresAt, tokenHash)
          .run()
      : await db
          .prepare('UPDATE sessions SET last_seen_at = ? WHERE token_hash = ?')
          .bind(input.lastSeenAt, tokenHash)
          .run();

  return (result.meta?.changes ?? 0) > 0;
}

export async function deleteSessionByTokenHash(
  db: D1Database,
  tokenHash: string,
): Promise<boolean> {
  const result = await db
    .prepare('DELETE FROM sessions WHERE token_hash = ?')
    .bind(tokenHash)
    .run();

  return (result.meta?.changes ?? 0) > 0;
}

export async function listUserSessionTokenHashes(
  db: D1Database,
  userId: string,
): Promise<readonly string[]> {
  const result = await db
    .prepare('SELECT token_hash FROM sessions WHERE user_id = ?')
    .bind(userId)
    .all<{ token_hash: string }>();

  return (result.results ?? []).map((row) => row.token_hash);
}
