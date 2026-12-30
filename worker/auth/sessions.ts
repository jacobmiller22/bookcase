import {
  deleteSessionByTokenHash,
  findSessionByTokenHash,
  findUserById,
  insertSession,
  listUserSessionTokenHashes,
  touchSession,
  type UserRow,
} from '../db';
import type { Env } from '../env';
import { SESSION_MAX_AGE_SECONDS } from './cookies';

const SLIDING_REFRESH_THRESHOLD_MS = 15 * 24 * 60 * 60 * 1000; // 15 days
const MIN_KV_TTL_SECONDS = 60;

interface CachedSession {
  readonly userId: string;
  readonly expiresAt: string;
}

export interface CreatedSession {
  readonly token: string;
  readonly tokenHash: string;
  readonly expiresAt: string;
}

export interface ResolvedSession {
  readonly user: UserRow;
  readonly tokenHash: string;
}

function sessionKvKey(tokenHash: string): string {
  return `sess:${tokenHash}`;
}

function toBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function generateOpaqueToken(): string {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  return toBase64Url(bytes);
}

export async function hashSessionToken(token: string): Promise<string> {
  const data = new TextEncoder().encode(token);
  const digest = await crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

export async function createSession(
  env: Env,
  userId: string,
  userAgent?: string | null,
): Promise<CreatedSession> {
  const token = generateOpaqueToken();
  const tokenHash = await hashSessionToken(token);
  const now = new Date();
  const expiresAt = new Date(now.getTime() + SESSION_MAX_AGE_SECONDS * 1000).toISOString();

  await insertSession(env.DB, {
    tokenHash,
    userId,
    expiresAt,
    createdAt: now.toISOString(),
    lastSeenAt: now.toISOString(),
    userAgent: userAgent ?? null,
  });

  await env.KV.put(
    sessionKvKey(tokenHash),
    JSON.stringify({ userId, expiresAt } satisfies CachedSession),
    { expirationTtl: SESSION_MAX_AGE_SECONDS },
  );

  return { token, tokenHash, expiresAt };
}

export async function resolveSession(
  env: Env,
  token: string,
): Promise<ResolvedSession | null> {
  const tokenHash = await hashSessionToken(token);
  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();

  const cached = await env.KV.get<CachedSession>(sessionKvKey(tokenHash), 'json');
  let userId: string | null = null;
  let expiresAt: string | null = null;
  let fromCache = false;

  if (cached && typeof cached.userId === 'string' && typeof cached.expiresAt === 'string') {
    userId = cached.userId;
    expiresAt = cached.expiresAt;
    fromCache = true;
  } else {
    const dbSession = await findSessionByTokenHash(env.DB, tokenHash);
    if (!dbSession) {
      return null;
    }
    userId = dbSession.user_id;
    expiresAt = dbSession.expires_at;
  }

  const expiresMs = Date.parse(expiresAt);
  if (!Number.isFinite(expiresMs) || expiresMs <= nowMs) {
    await revokeSession(env, tokenHash);
    return null;
  }

  const user = await findUserById(env.DB, userId);
  if (!user) {
    await revokeSession(env, tokenHash);
    return null;
  }

  const remainingMs = expiresMs - nowMs;
  if (remainingMs < SLIDING_REFRESH_THRESHOLD_MS) {
    const nextExpiresAt = new Date(nowMs + SESSION_MAX_AGE_SECONDS * 1000).toISOString();
    await touchSession(env.DB, tokenHash, {
      lastSeenAt: nowIso,
      expiresAt: nextExpiresAt,
    });
    await env.KV.put(
      sessionKvKey(tokenHash),
      JSON.stringify({ userId: user.id, expiresAt: nextExpiresAt } satisfies CachedSession),
      { expirationTtl: SESSION_MAX_AGE_SECONDS },
    );
  } else if (!fromCache) {
    const remainingSeconds = Math.floor(remainingMs / 1000);
    if (remainingSeconds >= MIN_KV_TTL_SECONDS) {
      await env.KV.put(
        sessionKvKey(tokenHash),
        JSON.stringify({ userId: user.id, expiresAt } satisfies CachedSession),
        { expirationTtl: remainingSeconds },
      );
    }
  }

  return { user, tokenHash };
}

export async function revokeSession(env: Env, tokenHash: string): Promise<void> {
  await Promise.all([
    deleteSessionByTokenHash(env.DB, tokenHash),
    env.KV.delete(sessionKvKey(tokenHash)),
  ]);
}

export async function revokeAllUserSessions(env: Env, userId: string): Promise<void> {
  const tokenHashes = await listUserSessionTokenHashes(env.DB, userId);
  if (tokenHashes.length === 0) return;

  await Promise.all(tokenHashes.map((hash) => env.KV.delete(sessionKvKey(hash))));
}
