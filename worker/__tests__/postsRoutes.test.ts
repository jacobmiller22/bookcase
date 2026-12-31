import { afterEach, describe, expect, it } from 'vitest';
import type { Library } from '../../src/domain/models';
import type {
  ActivityPost,
  CommentLikeMutationResult,
  CreateCommentResult,
  CreatePostResult,
  FeedPage,
  PostBookSnapshot,
  PostComment,
  PostReactionSummary,
} from '../../src/domain/posts';
import { createEmptyTombstones } from '../../src/domain/sync';
import { upsertCatalogBook } from '../db/catalog';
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

const DUNE_SNAPSHOT: PostBookSnapshot = {
  title: 'Dune',
  authors: ['Frank Herbert'],
  coverUrl: 'https://covers.openlibrary.org/b/isbn/9780441172719-M.jpg',
  isbn13: '9780441172719',
  pageCount: 412,
};

function createSampleLibrary(ownerId: string): Library {
  const now = '2026-12-30T15:00:00.000Z';
  return {
    id: `lib-${ownerId}`,
    ownerId,
    name: 'My Library',
    cases: [
      {
        id: 'case-1',
        name: 'Living Room',
        order: 0,
        shelves: [{ id: 'shelf-1', caseId: 'case-1', name: 'Top', order: 0 }],
      },
    ],
    books: [
      {
        id: 'book-dune',
        isbn13: '9780441172719',
        isbn10: '0441172717',
        title: 'Dune',
        authors: ['Frank Herbert'],
        coverUrl: DUNE_SNAPSHOT.coverUrl,
        publishedYear: 1965,
        pageCount: 412,
        placement: { caseId: 'case-1', shelfId: 'shelf-1', position: 0 },
        reading: {
          status: 'reading',
          progress: { unit: 'page', current: 120, total: 412 },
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
  personaId: 'alice' | 'bob_private',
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

describe('Activity Posts & Feed routes (/api/posts, /api/feed, /api/users/:handle/posts)', () => {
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

  it('creates and coalesces reading_progress posts preserving original from, and enforces author-only PATCH/DELETE', async () => {
    const env = setupEnv();
    const alice = await loginAs(env, 'alice');
    const bob = await loginAs(env, 'bob_private');

    // 1. Initial POST -> 201
    const createRes = await app.fetch(
      new Request('https://bookcase.jacobmiller22.com/api/posts', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Origin: 'https://bookcase.jacobmiller22.com',
          Cookie: alice.cookie,
        },
        body: JSON.stringify({
          type: 'reading_progress',
          book: DUNE_SNAPSHOT,
          payload: {
            type: 'reading_progress',
            from: { unit: 'page', current: 100, total: 412 },
            to: { unit: 'page', current: 140, total: 412 },
            deltaPages: 40,
            deltaPct: 10,
          },
          note: 'Great chapter!',
          visibility: 'inherit',
          clientSessionKey: 'book-dune:reading_progress:1',
        }),
      }),
      env,
    );
    expect(createRes.status).toBe(201);
    const created = (await createRes.json()) as { data: CreatePostResult };
    expect(created.data.coalesced).toBe(false);
    expect(created.data.post.note).toBe('Great chapter!');

    // 2. Coalesced POST with same clientSessionKey -> 200 preserving original `from` (100)
    const coalesceRes = await app.fetch(
      new Request('https://bookcase.jacobmiller22.com/api/posts', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Origin: 'https://bookcase.jacobmiller22.com',
          Cookie: alice.cookie,
        },
        body: JSON.stringify({
          type: 'reading_progress',
          book: DUNE_SNAPSHOT,
          payload: {
            type: 'reading_progress',
            from: { unit: 'page', current: 140, total: 412 },
            to: { unit: 'page', current: 182, total: 412 },
            deltaPages: 42,
            deltaPct: 10,
          },
          note: 'Finished part 1!',
          visibility: 'followers',
          clientSessionKey: 'book-dune:reading_progress:1',
        }),
      }),
      env,
    );
    expect(coalesceRes.status).toBe(200);
    const coalesced = (await coalesceRes.json()) as { data: CreatePostResult };
    expect(coalesced.data.coalesced).toBe(true);
    expect(coalesced.data.post.id).toBe(created.data.post.id);
    expect(coalesced.data.post.payload).toMatchObject({
      type: 'reading_progress',
      from: { unit: 'page', current: 100, total: 412 },
      to: { unit: 'page', current: 182, total: 412 },
      deltaPages: 82,
    });
    expect(coalesced.data.post.note).toBe('Finished part 1!');
    expect(coalesced.data.post.visibility).toBe('followers');

    const postId = created.data.post.id;

    // 3. Non-author PATCH/DELETE -> 403 FORBIDDEN
    const bobPatch = await app.fetch(
      new Request(`https://bookcase.jacobmiller22.com/api/posts/${postId}`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Origin: 'https://bookcase.jacobmiller22.com',
          Cookie: bob.cookie,
        },
        body: JSON.stringify({ note: 'Hacked' }),
      }),
      env,
    );
    expect(bobPatch.status).toBe(403);

    const bobDelete = await app.fetch(
      new Request(`https://bookcase.jacobmiller22.com/api/posts/${postId}`, {
        method: 'DELETE',
        headers: {
          Origin: 'https://bookcase.jacobmiller22.com',
          Cookie: bob.cookie,
        },
      }),
      env,
    );
    expect(bobDelete.status).toBe(403);

    // 4. Author PATCH & DELETE -> 200, then 404
    const alicePatch = await app.fetch(
      new Request(`https://bookcase.jacobmiller22.com/api/posts/${postId}`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Origin: 'https://bookcase.jacobmiller22.com',
          Cookie: alice.cookie,
        },
        body: JSON.stringify({ note: 'Updated reflection', visibility: 'inherit' }),
      }),
      env,
    );
    expect(alicePatch.status).toBe(200);
    const patchedBody = (await alicePatch.json()) as { data: { post: ActivityPost } };
    expect(patchedBody.data.post.note).toBe('Updated reflection');
    expect(patchedBody.data.post.visibility).toBe('inherit');

    const aliceDelete = await app.fetch(
      new Request(`https://bookcase.jacobmiller22.com/api/posts/${postId}`, {
        method: 'DELETE',
        headers: {
          Origin: 'https://bookcase.jacobmiller22.com',
          Cookie: alice.cookie,
        },
      }),
      env,
    );
    expect(aliceDelete.status).toBe(200);
    expect(await aliceDelete.json()).toEqual({ data: { deleted: true } });

    const missingPatch = await app.fetch(
      new Request(`https://bookcase.jacobmiller22.com/api/posts/${postId}`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Origin: 'https://bookcase.jacobmiller22.com',
          Cookie: alice.cookie,
        },
        body: JSON.stringify({ note: 'Too late' }),
      }),
      env,
    );
    expect(missingPatch.status).toBe(404);
  });

  it('enforces inherit/followers/private privacy matrix, unfollow feed removal, cursor pagination, and post survival after book deletion', async () => {
    const env = setupEnv();
    const alice = await loginAs(env, 'alice');
    const bob = await loginAs(env, 'bob_private');

    // Save Alice's library with Dune
    const putLib1 = await app.fetch(
      new Request('https://bookcase.jacobmiller22.com/api/me/library', {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Origin: 'https://bookcase.jacobmiller22.com',
          Cookie: alice.cookie,
        },
        body: JSON.stringify({
          baseRevision: 0,
          library: createSampleLibrary(alice.userId),
          tombstones: createEmptyTombstones(),
        }),
      }),
      env,
    );
    expect(putLib1.status).toBe(200);

    // Alice creates 3 posts with distinct visibilities
    const createPost = async (
      cookie: string,
      note: string,
      visibility: 'inherit' | 'followers' | 'private',
      libraryId?: string,
      libraryBookId?: string,
    ) => {
      const res = await app.fetch(
        new Request('https://bookcase.jacobmiller22.com/api/posts', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Origin: 'https://bookcase.jacobmiller22.com',
            Cookie: cookie,
          },
          body: JSON.stringify({
            type: 'book_started',
            libraryId: libraryId ?? null,
            libraryBookId: libraryBookId ?? null,
            book: DUNE_SNAPSHOT,
            payload: { type: 'book_started', fromStatus: 'unread' },
            note,
            visibility,
          }),
        }),
        env,
      );
      expect(res.status).toBe(201);
    };

    await createPost(alice.cookie, 'alice-inherit', 'inherit', `lib-${alice.userId}`, 'book-dune');
    await createPost(alice.cookie, 'alice-followers', 'followers');
    await createPost(alice.cookie, 'alice-private', 'private');
    await createPost(bob.cookie, 'bob-inherit', 'inherit');

    // Anon on @bob_private -> 403 PRIVATE_PROFILE
    const anonBobPosts = await app.fetch(
      new Request('https://bookcase.jacobmiller22.com/api/users/bob_private/posts'),
      env,
    );
    expect(anonBobPosts.status).toBe(403);

    // Anon on @alice -> sees only 'inherit'
    const anonAlicePosts = await app.fetch(
      new Request('https://bookcase.jacobmiller22.com/api/users/alice/posts'),
      env,
    );
    expect(anonAlicePosts.status).toBe(200);
    const anonAliceBody = (await anonAlicePosts.json()) as { data: FeedPage };
    expect(anonAliceBody.data.posts.map((p) => p.note)).toEqual(['alice-inherit']);

    // Bob follows public Alice -> Bob sees inherit + followers (not private) on /api/users/alice/posts and /api/feed
    await app.fetch(
      new Request('https://bookcase.jacobmiller22.com/api/users/alice/follow', {
        method: 'POST',
        headers: { Origin: 'https://bookcase.jacobmiller22.com', Cookie: bob.cookie },
      }),
      env,
    );

    const bobViewingAlice = await app.fetch(
      new Request('https://bookcase.jacobmiller22.com/api/users/alice/posts'),
      env,
    );
    expect(((await bobViewingAlice.json()) as { data: FeedPage }).data.posts.map((p) => p.note)).toEqual([
      'alice-inherit',
    ]);

    const bobAuthedViewingAlice = await app.fetch(
      new Request('https://bookcase.jacobmiller22.com/api/users/alice/posts', {
        headers: { Cookie: bob.cookie },
      }),
      env,
    );
    const bobAuthedNotes = ((await bobAuthedViewingAlice.json()) as { data: FeedPage }).data.posts.map(
      (p) => p.note,
    );
    expect(new Set(bobAuthedNotes)).toEqual(new Set(['alice-inherit', 'alice-followers']));

    // Cursor pagination on Bob's feed (has bob-inherit, alice-followers, alice-inherit = 3 posts)
    const page1Res = await app.fetch(
      new Request('https://bookcase.jacobmiller22.com/api/feed?limit=2', {
        headers: { Cookie: bob.cookie },
      }),
      env,
    );
    expect(page1Res.status).toBe(200);
    const page1 = ((await page1Res.json()) as { data: FeedPage }).data;
    expect(page1.posts).toHaveLength(2);
    expect(page1.nextCursor).toBeTruthy();

    const page2Res = await app.fetch(
      new Request(
        `https://bookcase.jacobmiller22.com/api/feed?limit=2&cursor=${encodeURIComponent(page1.nextCursor!)}`,
        { headers: { Cookie: bob.cookie } },
      ),
      env,
    );
    expect(page2Res.status).toBe(200);
    const page2 = ((await page2Res.json()) as { data: FeedPage }).data;
    expect(page2.posts).toHaveLength(1);
    expect(page2.nextCursor).toBeNull();

    const allFeedNotes = [...page1.posts, ...page2.posts].map((p) => p.note);
    expect(new Set(allFeedNotes)).toEqual(
      new Set(['bob-inherit', 'alice-followers', 'alice-inherit']),
    );

    // Unfollow Alice -> Alice's posts disappear from Bob's feed immediately
    await app.fetch(
      new Request('https://bookcase.jacobmiller22.com/api/users/alice/follow', {
        method: 'DELETE',
        headers: { Origin: 'https://bookcase.jacobmiller22.com', Cookie: bob.cookie },
      }),
      env,
    );
    const bobFeedAfterUnfollow = await app.fetch(
      new Request('https://bookcase.jacobmiller22.com/api/feed', {
        headers: { Cookie: bob.cookie },
      }),
      env,
    );
    const notesAfterUnfollow = (
      (await bobFeedAfterUnfollow.json()) as { data: FeedPage }
    ).data.posts.map((p) => p.note);
    expect(notesAfterUnfollow).toEqual(['bob-inherit']);

    // Alice deletes Dune from her library -> historical post still survives with book snapshot
    const emptyLib = { ...createSampleLibrary(alice.userId), books: [] };
    const putLib2 = await app.fetch(
      new Request('https://bookcase.jacobmiller22.com/api/me/library', {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Origin: 'https://bookcase.jacobmiller22.com',
          Cookie: alice.cookie,
        },
        body: JSON.stringify({
          baseRevision: 1,
          library: emptyLib,
          tombstones: {
            ...createEmptyTombstones(),
            books: { 'book-dune': '2026-12-30T15:10:00.000Z' },
          },
        }),
      }),
      env,
    );
    expect(putLib2.status).toBe(200);

    const aliceFeedAfterDelete = await app.fetch(
      new Request('https://bookcase.jacobmiller22.com/api/feed', {
        headers: { Cookie: alice.cookie },
      }),
      env,
    );
    const survivingPosts = ((await aliceFeedAfterDelete.json()) as { data: FeedPage }).data.posts;
    expect(survivingPosts).toHaveLength(3);
    expect(survivingPosts.find((p) => p.note === 'alice-inherit')?.book.title).toBe('Dune');
  });

  it('upgrades legacy third-party post.book.coverUrl on GET /api/feed when catalog_books has cover_r2_key', async () => {
    const env = setupEnv();
    const alice = await loginAs(env, 'alice');

    await app.fetch(
      new Request('https://bookcase.jacobmiller22.com/api/posts', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Origin: 'https://bookcase.jacobmiller22.com',
          Cookie: alice.cookie,
        },
        body: JSON.stringify({
          type: 'book_started',
          book: DUNE_SNAPSHOT,
          payload: { type: 'book_started' },
          note: 'Starting Dune',
        }),
      }),
      env,
    );

    const now = '2026-12-30T12:00:00.000Z';
    const expires = '2027-03-30T12:00:00.000Z';
    await upsertCatalogBook(env.DB, {
      isbn13: '9780441172719',
      isbn10: '0441172717',
      status: 'found',
      title: 'Dune',
      authors: ['Frank Herbert'],
      publishedYear: 1965,
      pageCount: 688,
      coverR2Key: 'covers/v1/isbn/9780441172719',
      coverSourceUrl: 'https://covers.openlibrary.org/b/isbn/9780441172719-M.jpg',
      coverContentType: 'image/jpeg',
      coverBytes: 4096,
      coverStatus: 'stored',
      source: 'open-library',
      fetchedAt: now,
      expiresAt: expires,
      updatedAt: now,
    });

    const feedRes = await app.fetch(
      new Request('https://bookcase.jacobmiller22.com/api/feed', {
        headers: { Cookie: alice.cookie },
      }),
      env,
    );
    expect(feedRes.status).toBe(200);
    const body = (await feedRes.json()) as { data: FeedPage };
    expect(body.data.posts[0]?.book.coverUrl).toBe(
      'https://covers.bookcase.jacobmiller22.com/covers/v1/isbn/9780441172719',
    );
  });

  it('supports reactions and threaded comments routes with visibility and moderation checks', async () => {
    const env = setupEnv();
    const alice = await loginAs(env, 'alice');
    const bob = await loginAs(env, 'bob_private');

    const createRes = await app.fetch(
      new Request('https://bookcase.jacobmiller22.com/api/posts', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Origin: 'https://bookcase.jacobmiller22.com',
          Cookie: alice.cookie,
        },
        body: JSON.stringify({
          type: 'reading_progress',
          book: DUNE_SNAPSHOT,
          payload: {
            type: 'reading_progress',
            from: null,
            to: { unit: 'page', current: 214, total: 496 },
            deltaPages: 40,
            deltaPct: 8,
          },
          visibility: 'inherit',
        }),
      }),
      env,
    );
    expect(createRes.status).toBe(201);
    const postId = ((await createRes.json()) as { data: CreatePostResult }).data.post.id;

    // Unauthenticated reaction -> 401
    const anonReact = await app.fetch(
      new Request(`https://bookcase.jacobmiller22.com/api/posts/${postId}/reactions`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Origin: 'https://bookcase.jacobmiller22.com',
        },
        body: JSON.stringify({ reaction: 'heart' }),
      }),
      env,
    );
    expect(anonReact.status).toBe(401);

    // Invalid reaction -> 400
    const badReact = await app.fetch(
      new Request(`https://bookcase.jacobmiller22.com/api/posts/${postId}/reactions`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Origin: 'https://bookcase.jacobmiller22.com',
          Cookie: bob.cookie,
        },
        body: JSON.stringify({ reaction: 'banana' }),
      }),
      env,
    );
    expect(badReact.status).toBe(400);

    // Bob reacts with heart -> 200
    const bobReact = await app.fetch(
      new Request(`https://bookcase.jacobmiller22.com/api/posts/${postId}/reactions`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Origin: 'https://bookcase.jacobmiller22.com',
          Cookie: bob.cookie,
        },
        body: JSON.stringify({ reaction: 'heart' }),
      }),
      env,
    );
    expect(bobReact.status).toBe(200);
    const reactData = (await bobReact.json()) as {
      data: { postId: string; reactions: PostReactionSummary[] };
    };
    expect(reactData.data.reactions).toEqual([
      { reaction: 'heart', count: 1, viewerReacted: true },
    ]);

    // Bob creates a comment -> 201
    const bobComment = await app.fetch(
      new Request(`https://bookcase.jacobmiller22.com/api/posts/${postId}/comments`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Origin: 'https://bookcase.jacobmiller22.com',
          Cookie: bob.cookie,
        },
        body: JSON.stringify({ body: 'Loved that chapter!' }),
      }),
      env,
    );
    expect(bobComment.status).toBe(201);
    const c1 = ((await bobComment.json()) as { data: CreateCommentResult }).data;
    expect(c1.commentCount).toBe(1);

    // Alice replies to Bob's comment -> 201
    const aliceReply = await app.fetch(
      new Request(`https://bookcase.jacobmiller22.com/api/posts/${postId}/comments`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Origin: 'https://bookcase.jacobmiller22.com',
          Cookie: alice.cookie,
        },
        body: JSON.stringify({
          body: 'Same here!',
          parentCommentId: c1.comment.id,
        }),
      }),
      env,
    );
    expect(aliceReply.status).toBe(201);
    const c2 = ((await aliceReply.json()) as { data: CreateCommentResult }).data;
    expect(c2.comment.parentCommentId).toBe(c1.comment.id);
    expect(c2.commentCount).toBe(2);

    // Anonymous viewer can GET comments on public inherit post
    const anonComments = await app.fetch(
      new Request(`https://bookcase.jacobmiller22.com/api/posts/${postId}/comments`),
      env,
    );
    expect(anonComments.status).toBe(200);
    const listed = ((await anonComments.json()) as {
      data: { comments: PostComment[] };
    }).data.comments;
    expect(listed).toHaveLength(2);

    // Bob removes heart reaction -> 200
    const bobUnreact = await app.fetch(
      new Request(
        `https://bookcase.jacobmiller22.com/api/posts/${postId}/reactions/heart`,
        {
          method: 'DELETE',
          headers: {
            Origin: 'https://bookcase.jacobmiller22.com',
            Cookie: bob.cookie,
          },
        },
      ),
      env,
    );
    expect(bobUnreact.status).toBe(200);
    expect(
      ((await bobUnreact.json()) as { data: { reactions: PostReactionSummary[] } })
        .data.reactions,
    ).toEqual([]);

    // Bob likes Alice's reply -> 200 with topComment
    const bobLikeComment = await app.fetch(
      new Request(
        `https://bookcase.jacobmiller22.com/api/posts/${postId}/comments/${c2.comment.id}/likes`,
        {
          method: 'POST',
          headers: {
            Origin: 'https://bookcase.jacobmiller22.com',
            Cookie: bob.cookie,
          },
        },
      ),
      env,
    );
    expect(bobLikeComment.status).toBe(200);
    const likedBody = (await bobLikeComment.json()) as {
      data: CommentLikeMutationResult;
    };
    expect(likedBody.data.likeCount).toBe(1);
    expect(likedBody.data.viewerLiked).toBe(true);
    expect(likedBody.data.topComment?.id).toBe(c2.comment.id);

    // Bob unlikes Alice's reply -> 200 with topComment null
    const bobUnlikeComment = await app.fetch(
      new Request(
        `https://bookcase.jacobmiller22.com/api/posts/${postId}/comments/${c2.comment.id}/likes`,
        {
          method: 'DELETE',
          headers: {
            Origin: 'https://bookcase.jacobmiller22.com',
            Cookie: bob.cookie,
          },
        },
      ),
      env,
    );
    expect(bobUnlikeComment.status).toBe(200);
    expect(
      ((await bobUnlikeComment.json()) as { data: CommentLikeMutationResult })
        .data.topComment,
    ).toBeNull();

    // Post author Alice deletes Bob's root comment -> 200, commentCount drops to 0
    const aliceDelComment = await app.fetch(
      new Request(
        `https://bookcase.jacobmiller22.com/api/posts/${postId}/comments/${c1.comment.id}`,
        {
          method: 'DELETE',
          headers: {
            Origin: 'https://bookcase.jacobmiller22.com',
            Cookie: alice.cookie,
          },
        },
      ),
      env,
    );
    expect(aliceDelComment.status).toBe(200);
    expect(await aliceDelComment.json()).toEqual({
      data: { deleted: true, commentCount: 0, topComment: null },
    });
  });
});
