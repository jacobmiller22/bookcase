import { afterEach, describe, expect, it } from 'vitest';
import type { Library } from '../../src/domain/models';
import type {
  DiscoverUserSummary,
  FollowActionResult,
  FollowRequestItem,
  OutgoingFollowRequestItem,
  RemoteUserLibrary,
  UserProfileDetail,
  UserSummary,
} from '../../src/domain/social';
import { createEmptyTombstones } from '../../src/domain/sync';
import type { Env } from '../env';
import { app } from '../index';
import { createR2Double } from '../test/r2Double';
import { createTestSqliteD1 } from '../test/sqliteD1';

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

function createSampleLibrary(ownerId: string, title: string): Library {
  const now = '2026-12-30T14:00:00.000Z';
  return {
    id: `lib-${ownerId}`,
    ownerId,
    name: `${title} Library`,
    cases: [
      {
        id: 'case-1',
        name: 'Main Case',
        order: 0,
        shelves: [
          {
            id: 'shelf-1',
            caseId: 'case-1',
            name: 'Shelf A',
            order: 0,
          },
        ],
      },
    ],
    books: [
      {
        id: `book-${ownerId}`,
        isbn13: '9780441172719',
        isbn10: '0441172717',
        title,
        authors: ['Frank Herbert'],
        coverUrl: null,
        publishedYear: 1965,
        pageCount: 412,
        placement: { caseId: 'case-1', shelfId: 'shelf-1', position: 0 },
        reading: {
          status: 'reading',
          progress: { unit: 'page', current: 100, total: 412 },
          startedAt: now,
          finishedAt: null,
          updatedAt: now,
        },
        addedAt: now,
      },
    ],
    createdAt: now,
    updatedAt: now,
  };
}

async function loginAs(
  env: Env,
  personaId: 'alice' | 'bob_private' | 'new_reader',
): Promise<{ cookie: string; userId: string }> {
  const res = await app.fetch(
    new Request('https://bookcase.jacobmiller22.com/api/auth/dev-login', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Origin: 'https://bookcase.jacobmiller22.com',
      },
      body: JSON.stringify({ personaId }),
    }),
    env,
  );
  expect(res.status).toBe(200);
  const cookie = res.headers.get('Set-Cookie')!.split(';')[0];
  const body = (await res.json()) as { data: { user: { id: string } } };
  return { cookie, userId: body.data.user.id };
}

async function seedLibrary(env: Env, cookie: string, userId: string, title: string) {
  const res = await app.fetch(
    new Request('https://bookcase.jacobmiller22.com/api/me/library', {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Origin: 'https://bookcase.jacobmiller22.com',
        Cookie: cookie,
      },
      body: JSON.stringify({
        baseRevision: 0,
        library: createSampleLibrary(userId, title),
        tombstones: createEmptyTombstones(),
      }),
    }),
    env,
  );
  expect(res.status).toBe(200);
}

describe('Social & Follow Graph routes (/api/users/*, /api/me/*)', () => {
  const closers: Array<() => void> = [];

  afterEach(() => {
    while (closers.length > 0) {
      closers.pop()?.();
    }
  });

  function setupEnv(): Env {
    const { db, close } = createTestSqliteD1();
    closers.push(close);
    return {
      DB: db,
      KV: createKvDouble(),
      COVERS: createR2Double(),
      COVERS_BASE_URL: 'https://covers.bookcase.jacobmiller22.com',
      ALLOW_DEV_AUTH: 'true',
      APP_ORIGIN: 'https://bookcase.jacobmiller22.com',
    };
  }

  it('enforces the complete privacy matrix on profiles and libraries', async () => {
    const env = setupEnv();
    const alice = await loginAs(env, 'alice');
    const bob = await loginAs(env, 'bob_private');
    await seedLibrary(env, alice.cookie, alice.userId, 'Dune');
    await seedLibrary(env, bob.cookie, bob.userId, 'Foundation');

    // Anonymous can view public @alice profile & library
    const anonAliceProfile = await app.fetch(
      new Request('https://bookcase.jacobmiller22.com/api/users/alice'),
      env,
    );
    expect(anonAliceProfile.status).toBe(200);
    const aliceProfileData = (await anonAliceProfile.json()) as {
      data: { profile: UserProfileDetail };
    };
    expect(aliceProfileData.data.profile.canViewLibrary).toBe(true);
    expect(aliceProfileData.data.profile.bookCount).toBe(1);

    const anonAliceLib = await app.fetch(
      new Request('https://bookcase.jacobmiller22.com/api/users/alice/library'),
      env,
    );
    expect(anonAliceLib.status).toBe(200);
    const aliceLibData = (await anonAliceLib.json()) as { data: RemoteUserLibrary };
    expect(aliceLibData.data.library?.books[0]?.title).toBe('Dune');
    expect(aliceLibData.data.readingStats.reading).toBe(1);

    // Anonymous sees @bob_private minimal header with bookCount: null and 403 on library
    const anonBobProfile = await app.fetch(
      new Request('https://bookcase.jacobmiller22.com/api/users/bob_private'),
      env,
    );
    expect(anonBobProfile.status).toBe(200);
    const bobProfileData = (await anonBobProfile.json()) as {
      data: { profile: UserProfileDetail };
    };
    expect(bobProfileData.data.profile.canViewLibrary).toBe(false);
    expect(bobProfileData.data.profile.bookCount).toBeNull();

    const anonBobLib = await app.fetch(
      new Request('https://bookcase.jacobmiller22.com/api/users/bob_private/library'),
      env,
    );
    expect(anonBobLib.status).toBe(403);
    expect(await anonBobLib.json()).toEqual({
      error: { code: 'PRIVATE_PROFILE', message: 'This profile is private' },
    });

    // Self can always view own private library
    const bobSelfLib = await app.fetch(
      new Request('https://bookcase.jacobmiller22.com/api/users/bob_private/library', {
        headers: { Cookie: bob.cookie },
      }),
      env,
    );
    expect(bobSelfLib.status).toBe(200);

    // Alice requests to follow Bob -> pending -> still 403
    const followBobRes = await app.fetch(
      new Request('https://bookcase.jacobmiller22.com/api/users/bob_private/follow', {
        method: 'POST',
        headers: { Origin: 'https://bookcase.jacobmiller22.com', Cookie: alice.cookie },
      }),
      env,
    );
    expect(followBobRes.status).toBe(200);
    expect(await followBobRes.json()).toEqual({
      data: { handle: 'bob_private', relationship: 'pending' } satisfies FollowActionResult,
    });

    const pendingAliceBobLib = await app.fetch(
      new Request('https://bookcase.jacobmiller22.com/api/users/bob_private/library', {
        headers: { Cookie: alice.cookie },
      }),
      env,
    );
    expect(pendingAliceBobLib.status).toBe(403);

    // Bob accepts Alice's request -> Alice now gets 200 and Bob sees Alice followsViewer: true
    const acceptRes = await app.fetch(
      new Request(`https://bookcase.jacobmiller22.com/api/me/follow-requests/${alice.userId}/accept`, {
        method: 'POST',
        headers: { Origin: 'https://bookcase.jacobmiller22.com', Cookie: bob.cookie },
      }),
      env,
    );
    expect(acceptRes.status).toBe(200);

    const bobViewsAlice = await app.fetch(
      new Request('https://bookcase.jacobmiller22.com/api/users/alice', {
        headers: { Cookie: bob.cookie },
      }),
      env,
    );
    const bobViewsAliceBody = (await bobViewsAlice.json()) as {
      data: { profile: UserProfileDetail };
    };
    expect(bobViewsAliceBody.data.profile.followsViewer).toBe(true);
    expect(bobViewsAliceBody.data.profile.relationship).toBe('none');

    const acceptedAliceBobLib = await app.fetch(
      new Request('https://bookcase.jacobmiller22.com/api/users/bob_private/library', {
        headers: { Cookie: alice.cookie },
      }),
      env,
    );
    expect(acceptedAliceBobLib.status).toBe(200);
    const acceptedData = (await acceptedAliceBobLib.json()) as { data: RemoteUserLibrary };
    expect(acceptedData.data.library?.books[0]?.title).toBe('Foundation');

    // Bob removes Alice as a follower -> Alice is back to 403
    const removeRes = await app.fetch(
      new Request(`https://bookcase.jacobmiller22.com/api/me/followers/${alice.userId}`, {
        method: 'DELETE',
        headers: { Origin: 'https://bookcase.jacobmiller22.com', Cookie: bob.cookie },
      }),
      env,
    );
    expect(removeRes.status).toBe(200);

    const removedAliceBobLib = await app.fetch(
      new Request('https://bookcase.jacobmiller22.com/api/users/bob_private/library', {
        headers: { Cookie: alice.cookie },
      }),
      env,
    );
    expect(removedAliceBobLib.status).toBe(403);
  });

  it('supports public instant follow/unfollow, self-follow 400, request rejection, and lists', async () => {
    const env = setupEnv();
    const alice = await loginAs(env, 'alice');
    const bob = await loginAs(env, 'bob_private');

    // Self-follow -> 400 CANNOT_FOLLOW_SELF
    const selfFollowRes = await app.fetch(
      new Request('https://bookcase.jacobmiller22.com/api/users/alice/follow', {
        method: 'POST',
        headers: { Origin: 'https://bookcase.jacobmiller22.com', Cookie: alice.cookie },
      }),
      env,
    );
    expect(selfFollowRes.status).toBe(400);
    expect(await selfFollowRes.json()).toEqual({
      error: { code: 'CANNOT_FOLLOW_SELF', message: 'You cannot follow yourself' },
    });

    // Bob follows public Alice -> instant 'following'
    const bobFollowAlice = await app.fetch(
      new Request('https://bookcase.jacobmiller22.com/api/users/alice/follow', {
        method: 'POST',
        headers: { Origin: 'https://bookcase.jacobmiller22.com', Cookie: bob.cookie },
      }),
      env,
    );
    expect(bobFollowAlice.status).toBe(200);
    expect(await bobFollowAlice.json()).toEqual({
      data: { handle: 'alice', relationship: 'following' },
    });

    // Lists reflect the relationship
    const bobFollowing = await app.fetch(
      new Request('https://bookcase.jacobmiller22.com/api/me/following', {
        headers: { Cookie: bob.cookie },
      }),
      env,
    );
    const bobFollowingBody = (await bobFollowing.json()) as { data: { users: UserSummary[] } };
    expect(bobFollowingBody.data.users.map((u) => u.handle)).toEqual(['alice']);

    const aliceFollowers = await app.fetch(
      new Request('https://bookcase.jacobmiller22.com/api/me/followers', {
        headers: { Cookie: alice.cookie },
      }),
      env,
    );
    const aliceFollowersBody = (await aliceFollowers.json()) as { data: { users: UserSummary[] } };
    expect(aliceFollowersBody.data.users.map((u) => u.handle)).toEqual(['bob_private']);

    // Unfollow
    const unfollowRes = await app.fetch(
      new Request('https://bookcase.jacobmiller22.com/api/users/alice/follow', {
        method: 'DELETE',
        headers: { Origin: 'https://bookcase.jacobmiller22.com', Cookie: bob.cookie },
      }),
      env,
    );
    expect(unfollowRes.status).toBe(200);
    expect(await unfollowRes.json()).toEqual({
      data: { handle: 'alice', relationship: 'none' },
    });

    // Alice requests Bob, Bob rejects
    await app.fetch(
      new Request('https://bookcase.jacobmiller22.com/api/users/bob_private/follow', {
        method: 'POST',
        headers: { Origin: 'https://bookcase.jacobmiller22.com', Cookie: alice.cookie },
      }),
      env,
    );
    const reqsRes = await app.fetch(
      new Request('https://bookcase.jacobmiller22.com/api/me/follow-requests', {
        headers: { Cookie: bob.cookie },
      }),
      env,
    );
    const reqsBody = (await reqsRes.json()) as {
      data: {
        requests: FollowRequestItem[];
        outgoingRequests: OutgoingFollowRequestItem[];
      };
    };
    expect(reqsBody.data.requests).toHaveLength(1);
    expect(reqsBody.data.outgoingRequests).toHaveLength(0);

    // Alice sees Bob in outgoingRequests until canceled or rejected
    const aliceReqsRes = await app.fetch(
      new Request('https://bookcase.jacobmiller22.com/api/me/follow-requests', {
        headers: { Cookie: alice.cookie },
      }),
      env,
    );
    const aliceReqsBody = (await aliceReqsRes.json()) as {
      data: {
        requests: FollowRequestItem[];
        outgoingRequests: OutgoingFollowRequestItem[];
      };
    };
    expect(aliceReqsBody.data.outgoingRequests.map((r) => r.followee.handle)).toEqual([
      'bob_private',
    ]);

    const rejectRes = await app.fetch(
      new Request(`https://bookcase.jacobmiller22.com/api/me/follow-requests/${alice.userId}/reject`, {
        method: 'POST',
        headers: { Origin: 'https://bookcase.jacobmiller22.com', Cookie: bob.cookie },
      }),
      env,
    );
    expect(rejectRes.status).toBe(200);

    const missingReject = await app.fetch(
      new Request(`https://bookcase.jacobmiller22.com/api/me/follow-requests/${alice.userId}/reject`, {
        method: 'POST',
        headers: { Origin: 'https://bookcase.jacobmiller22.com', Cookie: bob.cookie },
      }),
      env,
    );
    expect(missingReject.status).toBe(404);
  });

  it('auto-accepts pending requests on private->public transition and escapes search LIKE wildcards', async () => {
    const env = setupEnv();
    const alice = await loginAs(env, 'alice');
    const bob = await loginAs(env, 'bob_private');

    // Alice requests Bob
    await app.fetch(
      new Request('https://bookcase.jacobmiller22.com/api/users/bob_private/follow', {
        method: 'POST',
        headers: { Origin: 'https://bookcase.jacobmiller22.com', Cookie: alice.cookie },
      }),
      env,
    );

    // Bob switches private -> public with acceptPendingRequests: true
    const patchRes = await app.fetch(
      new Request('https://bookcase.jacobmiller22.com/api/me/profile', {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Origin: 'https://bookcase.jacobmiller22.com',
          Cookie: bob.cookie,
        },
        body: JSON.stringify({ visibility: 'public', acceptPendingRequests: true }),
      }),
      env,
    );
    expect(patchRes.status).toBe(200);

    const bobFollowers = await app.fetch(
      new Request('https://bookcase.jacobmiller22.com/api/me/followers', {
        headers: { Cookie: bob.cookie },
      }),
      env,
    );
    const bobFollowersBody = (await bobFollowers.json()) as { data: { users: UserSummary[] } };
    expect(bobFollowersBody.data.users.map((u) => u.handle)).toEqual(['alice']);

    // Search escaping: '%' should NOT match everyone, '_' should match literal '_' in bob_private
    const pctSearch = await app.fetch(
      new Request('https://bookcase.jacobmiller22.com/api/users/search?q=%25'),
      env,
    );
    const pctBody = (await pctSearch.json()) as { data: { users: UserSummary[] } };
    expect(pctBody.data.users).toEqual([]);

    const underscoreSearch = await app.fetch(
      new Request('https://bookcase.jacobmiller22.com/api/users/search?q=bob_'),
      env,
    );
    const underscoreBody = (await underscoreSearch.json()) as { data: { users: UserSummary[] } };
    expect(underscoreBody.data.users.map((u) => u.handle)).toEqual(['bob_private']);
  });

  it('returns enriched bookCount, commonBookCount, and currentlyReadingTitle on /api/users/search while redacting private accounts', async () => {
    const env = setupEnv();
    const alice = await loginAs(env, 'alice');
    const bob = await loginAs(env, 'bob_private');
    await seedLibrary(env, alice.cookie, alice.userId, 'Dune');
    await seedLibrary(env, bob.cookie, bob.userId, 'Dune');

    // Bob (private) searches for Alice (public) -> sees Alice's bookCount, commonBookCount=1, currentlyReadingTitle='Dune'
    const bobSearchRes = await app.fetch(
      new Request('https://bookcase.jacobmiller22.com/api/users/search?q=alice', {
        headers: { Cookie: bob.cookie },
      }),
      env,
    );
    expect(bobSearchRes.status).toBe(200);
    const bobSearchRaw = await bobSearchRes.text();
    expect(bobSearchRaw).not.toContain('is_bot');
    expect(bobSearchRaw).not.toContain('isBot');
    const bobSearchBody = JSON.parse(bobSearchRaw) as { data: { users: DiscoverUserSummary[] } };
    expect(bobSearchBody.data.users[0]).toMatchObject({
      handle: 'alice',
      bookCount: 1,
      commonBookCount: 1,
      currentlyReadingTitle: 'Dune',
    });

    // Alice searches for unfollowed Bob (private) -> all three fields are null
    const aliceSearchRes = await app.fetch(
      new Request('https://bookcase.jacobmiller22.com/api/users/search?q=bob_private', {
        headers: { Cookie: alice.cookie },
      }),
      env,
    );
    expect(aliceSearchRes.status).toBe(200);
    const aliceSearchBody = (await aliceSearchRes.json()) as {
      data: { users: DiscoverUserSummary[] };
    };
    expect(aliceSearchBody.data.users[0]).toMatchObject({
      handle: 'bob_private',
      bookCount: null,
      commonBookCount: null,
      currentlyReadingTitle: null,
    });
  });
});
