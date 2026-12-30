import type { AuthUser, UserVisibility } from '../../src/domain/auth';
import type { OAuthProvider, UserRow } from './types';

export interface FindOrCreateOAuthUserInput {
  readonly provider: OAuthProvider;
  readonly providerSubject: string;
  readonly email?: string | null;
  readonly emailVerified?: boolean;
  readonly displayName?: string | null;
  readonly avatarUrl?: string | null;
  readonly now?: string;
}

export interface FindOrCreateOAuthUserResult {
  readonly user: UserRow;
  readonly created: boolean;
}

export interface CompleteUserOnboardingInput {
  readonly userId: string;
  readonly handle: string;
  readonly visibility: UserVisibility;
  readonly displayName?: string;
  readonly now?: string;
}

export interface UpdateUserProfileInput {
  readonly userId: string;
  readonly handle?: string;
  readonly displayName?: string;
  readonly bio?: string;
  readonly visibility?: UserVisibility;
  readonly avatarUrl?: string | null;
  readonly now?: string;
}

export type UserMutationResult =
  | { readonly ok: true; readonly user: UserRow }
  | { readonly ok: false; readonly code: 'USER_NOT_FOUND' | 'HANDLE_TAKEN' };

export function toAuthUser(row: UserRow): AuthUser {
  return {
    id: row.id,
    handle: row.handle,
    displayName: row.display_name,
    avatarUrl: row.avatar_url,
    bio: row.bio,
    visibility: row.visibility,
    onboardedAt: row.onboarded_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export async function findUserById(db: D1Database, userId: string): Promise<UserRow | null> {
  const row = await db
    .prepare('SELECT * FROM users WHERE id = ? LIMIT 1')
    .bind(userId)
    .first<UserRow>();
  return row ?? null;
}

export async function findUserByHandle(db: D1Database, handle: string): Promise<UserRow | null> {
  const row = await db
    .prepare('SELECT * FROM users WHERE LOWER(handle) = LOWER(?) LIMIT 1')
    .bind(handle)
    .first<UserRow>();
  return row ?? null;
}

async function findUserByOAuth(
  db: D1Database,
  provider: OAuthProvider,
  providerSubject: string,
): Promise<UserRow | null> {
  const row = await db
    .prepare(
      `SELECT u.*
       FROM oauth_accounts oa
       INNER JOIN users u ON u.id = oa.user_id
       WHERE oa.provider = ? AND oa.provider_subject = ?
       LIMIT 1`,
    )
    .bind(provider, providerSubject)
    .first<UserRow>();
  return row ?? null;
}

function isUniqueConstraintError(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error);
  return message.toLowerCase().includes('unique constraint failed');
}

export async function findOrCreateOAuthUser(
  db: D1Database,
  input: FindOrCreateOAuthUserInput,
): Promise<FindOrCreateOAuthUserResult> {
  const existing = await findUserByOAuth(db, input.provider, input.providerSubject);
  if (existing) {
    return { user: existing, created: false };
  }

  const now = input.now ?? new Date().toISOString();
  const userId = crypto.randomUUID();
  const oauthId = crypto.randomUUID();
  const displayName = (input.displayName?.trim() || 'Reader').slice(0, 50);
  const avatarUrl = input.avatarUrl ?? null;
  const email = input.email ?? null;
  const emailVerified = input.emailVerified ? 1 : 0;

  const insertUserStmt = db
    .prepare(
      `INSERT INTO users (id, handle, display_name, avatar_url, bio, visibility, onboarded_at, created_at, updated_at)
       VALUES (?, NULL, ?, ?, '', 'public', NULL, ?, ?)`,
    )
    .bind(userId, displayName, avatarUrl, now, now);

  const insertOAuthStmt = db
    .prepare(
      `INSERT INTO oauth_accounts (id, user_id, provider, provider_subject, email, email_verified, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
    )
    .bind(oauthId, userId, input.provider, input.providerSubject, email, emailVerified, now);

  try {
    await db.batch([insertUserStmt, insertOAuthStmt]);
  } catch (error) {
    if (isUniqueConstraintError(error)) {
      const raceWinner = await findUserByOAuth(db, input.provider, input.providerSubject);
      if (raceWinner) {
        return { user: raceWinner, created: false };
      }
    }
    throw error;
  }

  const createdUser: UserRow = {
    id: userId,
    handle: null,
    display_name: displayName,
    avatar_url: avatarUrl,
    bio: '',
    visibility: 'public',
    is_bot: 0,
    onboarded_at: null,
    created_at: now,
    updated_at: now,
  };

  return { user: createdUser, created: true };
}

export async function completeUserOnboarding(
  db: D1Database,
  input: CompleteUserOnboardingInput,
): Promise<UserMutationResult> {
  const existingUser = await findUserById(db, input.userId);
  if (!existingUser) {
    return { ok: false, code: 'USER_NOT_FOUND' };
  }

  const normalizedHandle = input.handle.toLowerCase();
  const handleOwner = await findUserByHandle(db, normalizedHandle);
  if (handleOwner && handleOwner.id !== input.userId) {
    return { ok: false, code: 'HANDLE_TAKEN' };
  }

  const now = input.now ?? new Date().toISOString();
  const nextDisplayName = input.displayName !== undefined ? input.displayName : existingUser.display_name;

  try {
    await db
      .prepare(
        `UPDATE users
         SET handle = ?,
             display_name = ?,
             visibility = ?,
             onboarded_at = COALESCE(onboarded_at, ?),
             updated_at = ?
         WHERE id = ?`,
      )
      .bind(normalizedHandle, nextDisplayName, input.visibility, now, now, input.userId)
      .run();
  } catch (error) {
    if (isUniqueConstraintError(error)) {
      return { ok: false, code: 'HANDLE_TAKEN' };
    }
    throw error;
  }

  const updated = await findUserById(db, input.userId);
  if (!updated) {
    return { ok: false, code: 'USER_NOT_FOUND' };
  }

  return { ok: true, user: updated };
}

export async function updateUserProfile(
  db: D1Database,
  input: UpdateUserProfileInput,
): Promise<UserMutationResult> {
  const existingUser = await findUserById(db, input.userId);
  if (!existingUser) {
    return { ok: false, code: 'USER_NOT_FOUND' };
  }

  const nextHandle = input.handle !== undefined ? input.handle.toLowerCase() : existingUser.handle;
  if (nextHandle !== null) {
    const handleOwner = await findUserByHandle(db, nextHandle);
    if (handleOwner && handleOwner.id !== input.userId) {
      return { ok: false, code: 'HANDLE_TAKEN' };
    }
  }

  const now = input.now ?? new Date().toISOString();
  const nextDisplayName = input.displayName !== undefined ? input.displayName : existingUser.display_name;
  const nextBio = input.bio !== undefined ? input.bio : existingUser.bio;
  const nextVisibility = input.visibility !== undefined ? input.visibility : existingUser.visibility;
  const nextAvatarUrl = input.avatarUrl !== undefined ? input.avatarUrl : existingUser.avatar_url;

  try {
    await db
      .prepare(
        `UPDATE users
         SET handle = ?,
             display_name = ?,
             bio = ?,
             visibility = ?,
             avatar_url = ?,
             updated_at = ?
         WHERE id = ?`,
      )
      .bind(nextHandle, nextDisplayName, nextBio, nextVisibility, nextAvatarUrl, now, input.userId)
      .run();
  } catch (error) {
    if (isUniqueConstraintError(error)) {
      return { ok: false, code: 'HANDLE_TAKEN' };
    }
    throw error;
  }

  const updated = await findUserById(db, input.userId);
  if (!updated) {
    return { ok: false, code: 'USER_NOT_FOUND' };
  }

  return { ok: true, user: updated };
}

export async function deleteUserAccount(db: D1Database, userId: string): Promise<boolean> {
  const result = await db
    .prepare('DELETE FROM users WHERE id = ?')
    .bind(userId)
    .run();

  return (result.meta?.changes ?? 0) > 0;
}
