import { afterEach, describe, expect, it } from 'vitest';
import {
  DEV_PERSONA_IDS,
  RESERVED_HANDLES,
  validateBio,
  validateDisplayName,
  validateHandle,
} from '../../../src/domain/auth';
import { normalizeIsbn } from '../../../src/domain/isbn';
import {
  formatActivityHeadline,
  isPostType,
  isPostVisibility,
  validatePostNote,
} from '../../../src/domain/posts';
import type { RemoteUserLibrary, UserProfileDetail, UserSummary } from '../../../src/domain/social';
import type { ActivityPost, FeedPage } from '../../../src/domain/posts';
import type { Env } from '../../env';
import { app } from '../../index';
import { createR2Double } from '../../test/r2Double';
import { createTestSqliteD1, type TestSqliteD1Handle } from '../../test/sqliteD1';
import { buildBotSeedDataset } from '../botAccounts.ts';
import { buildBotCleanSql, buildBotSeedBatches } from '../botSeedSql.ts';

function createKvDouble(): KVNamespace {
  const store = new Map<string, string>();
  return {
    async get(key: string, type?: string) {
      const val = store.get(key);
      if (val === undefined) return null;
      return type === 'json' ? JSON.parse(val) : val;
    },
    async put(key: string, value: string) {
      store.set(key, value);
    },
    async delete(key: string) {
      store.delete(key);
    },
  } as unknown as KVNamespace;
}

function makeEnv(db: D1Database, kv: KVNamespace): Env {
  return {
    DB: db,
    KV: kv,
    COVERS: createR2Double(),
    COVERS_BASE_URL: 'https://covers.bookcase.jacobmiller22.com',
    ALLOW_DEV_AUTH: 'true',
    APP_ORIGIN: 'http://localhost:5173',
  } as unknown as Env;
}

async function loginDevAlice(env: Env): Promise<string> {
  const res = await app.request(
    '/api/auth/dev-login',
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Origin: 'http://localhost:5173',
      },
      body: JSON.stringify({ personaId: 'alice' }),
    },
    env,
  );
  expect(res.status).toBe(200);
  const setCookie = res.headers.get('set-cookie');
  expect(setCookie).toBeTruthy();
  return setCookie!.split(';')[0]!;
}

describe('botAccounts dataset & SQL seeding', () => {
  let handle: TestSqliteD1Handle | null = null;

  afterEach(() => {
    handle?.close();
    handle = null;
  });

  it('defines 12 valid, unique bot personas with valid ISBNs, placements, reading states, and posts', () => {
    const dataset = buildBotSeedDataset('2026-12-30T12:00:00.000Z');
    expect(dataset.personas).toHaveLength(12);

    const handles = new Set<string>();
    const userIds = new Set<string>();
    const libraryIds = new Set<string>();
    const devPersonaSet = new Set<string>(DEV_PERSONA_IDS);

    for (const persona of dataset.personas) {
      const { user, library, posts } = persona;

      expect(user.isBot).toBe(true);
      expect(user.visibility).toBe('public');
      expect(handles.has(user.handle)).toBe(false);
      expect(userIds.has(user.id)).toBe(false);
      expect(libraryIds.has(library.id)).toBe(false);
      handles.add(user.handle);
      userIds.add(user.id);
      libraryIds.add(library.id);

      expect(devPersonaSet.has(user.handle)).toBe(false);
      expect(RESERVED_HANDLES.has(user.handle)).toBe(false);

      const handleCheck = validateHandle(user.handle);
      expect(handleCheck.ok).toBe(true);

      const nameCheck = validateDisplayName(user.displayName);
      expect(nameCheck.ok).toBe(true);

      const bioCheck = validateBio(user.bio);
      expect(bioCheck.ok).toBe(true);
      expect(user.bio.toLowerCase()).not.toContain('bot');

      expect(library.cases.length).toBeGreaterThanOrEqual(1);
      expect(library.books.length).toBeGreaterThanOrEqual(8);

      const caseIds = new Set(library.cases.map((c) => c.id));
      const shelfIds = new Map<string, string>();
      for (const c of library.cases) {
        for (const s of c.shelves) {
          expect(s.caseId).toBe(c.id);
          shelfIds.set(s.id, c.id);
        }
      }

      const bookIds = new Set<string>();
      for (const book of library.books) {
        expect(bookIds.has(book.id)).toBe(false);
        bookIds.add(book.id);

        expect(book.isbn10).toBeTruthy();
        const normalized = normalizeIsbn(book.isbn10!);
        expect(normalized).not.toBeNull();
        expect(book.isbn13).toBe(normalized!.isbn13);
        expect(book.coverUrl).toBe(
          `https://covers.openlibrary.org/b/isbn/${normalized!.isbn13}-L.jpg?default=false`,
        );

        if (book.placement) {
          expect(caseIds.has(book.placement.caseId)).toBe(true);
          if (book.placement.shelfId !== null) {
            expect(shelfIds.get(book.placement.shelfId)).toBe(book.placement.caseId);
          }
          expect(book.placement.position).toBeGreaterThanOrEqual(1);
        }

        if (book.reading.status === 'reading') {
          expect(book.reading.startedAt).toBeTruthy();
          expect(book.reading.progress).not.toBeNull();
        } else if (book.reading.status === 'read') {
          expect(book.reading.finishedAt).toBeTruthy();
        } else if (book.reading.status === 'unread') {
          expect(book.reading.progress).toBeNull();
        }
      }

      expect(posts.length).toBeGreaterThanOrEqual(3);
      for (const post of posts) {
        expect(post.authorId).toBe(user.id);
        expect(post.libraryId).toBe(library.id);
        expect(bookIds.has(post.libraryBookId)).toBe(true);
        expect(isPostType(post.type)).toBe(true);
        expect(isPostVisibility(post.visibility)).toBe(true);
        expect(validatePostNote(post.note).ok).toBe(true);

        const headline = formatActivityHeadline({
          type: post.type,
          book: post.book,
          payload: post.payload,
        });
        expect(headline.length).toBeGreaterThan(0);
      }
    }

    expect(dataset.follows.length).toBeGreaterThanOrEqual(24);
    for (const edge of dataset.follows) {
      expect(userIds.has(edge.followerId)).toBe(true);
      expect(userIds.has(edge.followeeId)).toBe(true);
      expect(edge.followerId).not.toBe(edge.followeeId);
    }
  });

  it('executes seed batches idempotently, preserves human follows, exposes bots cleanly via API, and cleans up via is_bot = 1', async () => {
    handle = createTestSqliteD1();
    const { db, sqlite } = handle;
    const kv = createKvDouble();
    const env = makeEnv(db, kv);

    const batches = buildBotSeedBatches('2026-12-30T12:00:00.000Z');
    for (const batch of batches) {
      expect(batch.sql).not.toMatch(/\b(BEGIN|COMMIT|ROLLBACK)\b/i);
      sqlite.exec(batch.sql);
    }

    const botCount = (
      sqlite.prepare('SELECT COUNT(*) AS count FROM users WHERE is_bot = 1').get() as {
        count: number;
      }
    ).count;
    expect(botCount).toBe(12);

    const libCount = (
      sqlite.prepare('SELECT COUNT(*) AS count FROM libraries').get() as {
        count: number;
      }
    ).count;
    expect(libCount).toBe(12);

    const bookCount = (
      sqlite.prepare('SELECT COUNT(*) AS count FROM library_books WHERE deleted_at IS NULL').get() as {
        count: number;
      }
    ).count;
    expect(bookCount).toBeGreaterThanOrEqual(96);

    const postCount = (
      sqlite.prepare('SELECT COUNT(*) AS count FROM posts WHERE deleted_at IS NULL').get() as {
        count: number;
      }
    ).count;
    expect(postCount).toBeGreaterThanOrEqual(36);

    // Log in a real human user (dev persona alice) and follow a bot
    const aliceCookie = await loginDevAlice(env);
    const followRes = await app.request(
      '/api/users/maren_reads/follow',
      {
        method: 'POST',
        headers: {
          Cookie: aliceCookie,
          Origin: 'http://localhost:5173',
        },
      },
      env,
    );
    expect(followRes.status).toBe(200);

    // Re-running all seed batches is idempotent and preserves human -> bot follow
    for (const batch of batches) {
      sqlite.exec(batch.sql);
    }

    const totalUsersAfterReseed = (
      sqlite.prepare('SELECT COUNT(*) AS count FROM users').get() as { count: number }
    ).count;
    expect(totalUsersAfterReseed).toBe(13); // 12 bots + alice

    // Search API returns bots without exposing is_bot / isBot
    const searchRes = await app.request('/api/users/search?limit=50', {}, env);
    expect(searchRes.status).toBe(200);
    const searchRaw = await searchRes.text();
    expect(searchRaw).not.toContain('is_bot');
    expect(searchRaw).not.toContain('isBot');
    const searchBody = JSON.parse(searchRaw) as { data: { users: UserSummary[] } };
    expect(searchBody.data.users.length).toBeGreaterThanOrEqual(12);
    expect(searchBody.data.users.some((u) => u.handle === 'maren_reads')).toBe(true);

    // Profile, library, and posts endpoints return full data without exposing is_bot
    const profileRes = await app.request('/api/users/maren_reads', { headers: { Cookie: aliceCookie } }, env);
    expect(profileRes.status).toBe(200);
    const profileRaw = await profileRes.text();
    expect(profileRaw).not.toContain('is_bot');
    expect(profileRaw).not.toContain('isBot');
    const profileBody = JSON.parse(profileRaw) as { data: { profile: UserProfileDetail } };
    expect(profileBody.data.profile.relationship).toBe('following');
    expect(profileBody.data.profile.followerCount).toBeGreaterThanOrEqual(1);
    expect(profileBody.data.profile.bookCount).toBe(8);

    const libRes = await app.request('/api/users/maren_reads/library', {}, env);
    expect(libRes.status).toBe(200);
    const libBody = (await libRes.json()) as { data: RemoteUserLibrary };
    expect(libBody.data.library?.cases.length).toBe(2);
    expect(libBody.data.library?.books.length).toBe(8);

    const postsRes = await app.request('/api/users/maren_reads/posts', {}, env);
    expect(postsRes.status).toBe(200);
    const postsBody = (await postsRes.json()) as { data: FeedPage };
    expect(postsBody.data.posts.length).toBe(4);

    // Alice's feed includes maren_reads's posts after following
    const feedRes = await app.request('/api/feed', { headers: { Cookie: aliceCookie } }, env);
    expect(feedRes.status).toBe(200);
    const feedBody = (await feedRes.json()) as { data: FeedPage };
    expect(feedBody.data.posts.some((p: ActivityPost) => p.author.handle === 'maren_reads')).toBe(true);

    // Cleanup SQL removes all bots and cascades cleanly while preserving human user
    sqlite.exec(buildBotCleanSql());

    const remainingBots = (
      sqlite.prepare('SELECT COUNT(*) AS count FROM users WHERE is_bot = 1').get() as {
        count: number;
      }
    ).count;
    expect(remainingBots).toBe(0);

    const remainingHumans = (
      sqlite.prepare('SELECT COUNT(*) AS count FROM users WHERE is_bot = 0').get() as {
        count: number;
      }
    ).count;
    expect(remainingHumans).toBe(1);

    const remainingPosts = (
      sqlite.prepare('SELECT COUNT(*) AS count FROM posts').get() as { count: number }
    ).count;
    expect(remainingPosts).toBe(0);

    const remainingLibs = (
      sqlite.prepare('SELECT COUNT(*) AS count FROM libraries').get() as { count: number }
    ).count;
    expect(remainingLibs).toBe(0);
  });
});
