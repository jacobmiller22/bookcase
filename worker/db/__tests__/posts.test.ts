import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { PostBookSnapshot } from '../../../src/domain/posts';
import { createEmptyTombstones } from '../../../src/domain/sync';
import { createTestSqliteD1, type TestSqliteD1Handle } from '../../test/sqliteD1';
import {
  addPostReaction,
  completeUserOnboarding,
  createOrCoalescePost,
  createPostComment,
  decodeFeedCursor,
  findOrCreateOAuthUser,
  followUser,
  likePostComment,
  listFeedPosts,
  listPostComments,
  listUserPosts,
  removePostReaction,
  saveCloudLibraryForUser,
  softDeletePost,
  softDeletePostComment,
  unlikePostComment,
  updatePost,
  type UserRow,
} from '../index';

const DUNE_SNAPSHOT: PostBookSnapshot = {
  title: 'Dune',
  authors: ['Frank Herbert'],
  coverUrl: 'https://example.com/dune.jpg',
  isbn13: '9780441172719',
  pageCount: 400,
};

async function createUser(
  db: D1Database,
  subject: string,
  handle: string,
  visibility: 'public' | 'private' = 'public',
): Promise<UserRow> {
  const { user } = await findOrCreateOAuthUser(db, {
    provider: 'google',
    providerSubject: subject,
    displayName: handle,
  });
  const res = await completeUserOnboarding(db, {
    userId: user.id,
    handle,
    displayName: handle,
    visibility,
  });
  if (!res.ok) throw new Error(`Failed onboarding ${handle}`);
  return res.user;
}

describe('worker/db/posts', () => {
  let handle: TestSqliteD1Handle;
  let alice: UserRow;
  let bob: UserRow;

  beforeEach(async () => {
    handle = createTestSqliteD1();
    alice = await createUser(handle.db, 'sub-alice', 'alice', 'public');
    bob = await createUser(handle.db, 'sub-bob', 'bob', 'public');
  });

  afterEach(() => {
    handle.close();
  });

  it('creates and coalesces reading_progress posts preserving original from and recomputing deltas', async () => {
    const first = await createOrCoalescePost(handle.db, {
      authorId: alice.id,
      now: '2026-12-30T10:00:00.000Z',
      input: {
        type: 'reading_progress',
        libraryId: 'lib-alice',
        libraryBookId: 'book-1',
        book: DUNE_SNAPSHOT,
        payload: {
          type: 'reading_progress',
          from: { unit: 'page', current: 100, total: 400 },
          to: { unit: 'page', current: 120, total: 400 },
          deltaPages: 20,
          deltaPct: 5,
        },
        note: 'Initial note',
        visibility: 'inherit',
        clientSessionKey: 'book-1:reading_progress:1',
      },
    });

    expect(first.coalesced).toBe(false);
    expect(first.post.payload).toMatchObject({
      type: 'reading_progress',
      from: { unit: 'page', current: 100, total: 400 },
      to: { unit: 'page', current: 120, total: 400 },
      deltaPages: 20,
      deltaPct: 5,
    });

    // Coalesce within same session key -> preserves original from=100, updates to=160, deltaPages=60, deltaPct=15
    const second = await createOrCoalescePost(handle.db, {
      authorId: alice.id,
      now: '2026-12-30T10:05:00.000Z',
      input: {
        type: 'reading_progress',
        libraryId: 'lib-alice',
        libraryBookId: 'book-1',
        book: DUNE_SNAPSHOT,
        payload: {
          type: 'reading_progress',
          from: { unit: 'page', current: 120, total: 400 },
          to: { unit: 'page', current: 160, total: 400 },
          deltaPages: 40,
          deltaPct: 10,
        },
        note: 'Updated note',
        visibility: 'followers',
        clientSessionKey: 'book-1:reading_progress:1',
      },
    });

    expect(second.coalesced).toBe(true);
    expect(second.post.id).toBe(first.post.id);
    expect(second.post.note).toBe('Updated note');
    expect(second.post.visibility).toBe('followers');
    expect(second.post.payload).toEqual({
      type: 'reading_progress',
      from: { unit: 'page', current: 100, total: 400 },
      to: { unit: 'page', current: 160, total: 400 },
      deltaPages: 60,
      deltaPct: 15,
    });

    // Soft-deleting allows reusing the same clientSessionKey for a new post
    expect(await softDeletePost(handle.db, { postId: first.post.id, authorId: alice.id })).toEqual({
      ok: true,
    });

    const third = await createOrCoalescePost(handle.db, {
      authorId: alice.id,
      now: '2026-12-30T10:10:00.000Z',
      input: {
        type: 'reading_progress',
        book: DUNE_SNAPSHOT,
        payload: {
          type: 'reading_progress',
          from: { unit: 'page', current: 160, total: 400 },
          to: { unit: 'page', current: 180, total: 400 },
          deltaPages: 20,
          deltaPct: 5,
        },
        clientSessionKey: 'book-1:reading_progress:1',
      },
    });
    expect(third.coalesced).toBe(false);
    expect(third.post.id).not.toBe(first.post.id);
  });

  it('enforces author-only permissions on updatePost and softDeletePost', async () => {
    const created = await createOrCoalescePost(handle.db, {
      authorId: alice.id,
      input: {
        type: 'book_started',
        book: DUNE_SNAPSHOT,
        payload: { type: 'book_started', fromStatus: 'unread' },
        note: 'Starting!',
      },
    });

    expect(
      await updatePost(handle.db, {
        postId: created.post.id,
        authorId: bob.id,
        note: 'Hacked',
      }),
    ).toEqual({ ok: false, code: 'FORBIDDEN' });

    expect(
      await softDeletePost(handle.db, {
        postId: created.post.id,
        authorId: bob.id,
      }),
    ).toEqual({ ok: false, code: 'FORBIDDEN' });

    const updated = await updatePost(handle.db, {
      postId: created.post.id,
      authorId: alice.id,
      note: 'Edited note',
      visibility: 'private',
    });
    expect(updated.ok).toBe(true);
    if (!updated.ok) throw new Error('expected ok');
    expect(updated.post.note).toBe('Edited note');
    expect(updated.post.visibility).toBe('private');

    expect(
      await updatePost(handle.db, {
        postId: 'missing-id',
        authorId: alice.id,
        note: 'Nope',
      }),
    ).toEqual({ ok: false, code: 'POST_NOT_FOUND' });
  });

  it('supports cursor pagination and visibility filtering in listFeedPosts and listUserPosts', async () => {
    await followUser(handle.db, { followerId: bob.id, targetUser: alice });
    await followUser(handle.db, { followerId: alice.id, targetUser: bob });

    // Alice creates 3 posts with different visibilities
    const p1 = await createOrCoalescePost(handle.db, {
      authorId: alice.id,
      now: '2026-12-30T10:00:00.000Z',
      input: {
        type: 'book_started',
        book: DUNE_SNAPSHOT,
        payload: { type: 'book_started', fromStatus: 'unread' },
        visibility: 'inherit',
      },
    });
    const p2 = await createOrCoalescePost(handle.db, {
      authorId: alice.id,
      now: '2026-12-30T11:00:00.000Z',
      input: {
        type: 'reading_progress',
        book: DUNE_SNAPSHOT,
        payload: {
          type: 'reading_progress',
          from: null,
          to: { unit: 'percentage', value: 50 },
          deltaPages: 200,
          deltaPct: 50,
        },
        visibility: 'followers',
      },
    });
    const p3 = await createOrCoalescePost(handle.db, {
      authorId: alice.id,
      now: '2026-12-30T12:00:00.000Z',
      input: {
        type: 'book_finished',
        book: DUNE_SNAPSHOT,
        payload: { type: 'book_finished', startedAt: null, finishedAt: null, pageCount: 400 },
        visibility: 'private',
      },
    });

    // Bob's feed sees p2 and p1 (not p3 private), paginated with limit=1
    const page1 = await listFeedPosts(handle.db, { viewerId: bob.id, limit: 1 });
    expect(page1.posts.map((p) => p.id)).toEqual([p2.post.id]);
    expect(page1.posts[0]!.author.relationship).toBe('following');
    expect(page1.posts[0]!.author.followsViewer).toBe(true);
    expect(page1.nextCursor).not.toBeNull();

    const page2 = await listFeedPosts(handle.db, {
      viewerId: bob.id,
      cursor: decodeFeedCursor(page1.nextCursor!),
      limit: 1,
    });
    expect(page2.posts.map((p) => p.id)).toEqual([p1.post.id]);
    expect(page2.nextCursor).toBeNull();

    // listUserPosts visibility matrix
    const selfPosts = await listUserPosts(handle.db, {
      targetUserId: alice.id,
      viewerId: alice.id,
      followStatus: 'none',
    });
    expect(selfPosts.posts.map((p) => p.id)).toEqual([p3.post.id, p2.post.id, p1.post.id]);

    const followerPosts = await listUserPosts(handle.db, {
      targetUserId: alice.id,
      viewerId: bob.id,
      followStatus: 'accepted',
    });
    expect(followerPosts.posts.map((p) => p.id)).toEqual([p2.post.id, p1.post.id]);

    const anonPosts = await listUserPosts(handle.db, {
      targetUserId: alice.id,
      viewerId: null,
      followStatus: 'none',
    });
    expect(anonPosts.posts.map((p) => p.id)).toEqual([p1.post.id]);
  });

  it('preserves historical posts via book_snapshot_json after book is deleted from library_books', async () => {
    await saveCloudLibraryForUser(handle.db, {
      userId: alice.id,
      baseRevision: 0,
      library: {
        id: 'lib-alice',
        ownerId: alice.id,
        name: 'Alice Library',
        cases: [],
        books: [
          {
            id: 'book-temp',
            isbn13: '9780441172719',
            isbn10: null,
            title: 'Dune',
            authors: ['Frank Herbert'],
            coverUrl: 'https://example.com/dune.jpg',
            publishedYear: 1965,
            pageCount: 400,
            placement: null,
            reading: {
              status: 'read',
              progress: null,
              startedAt: null,
              finishedAt: null,
              updatedAt: null,
            },
            addedAt: '2026-12-01T00:00:00.000Z',
          },
        ],
        createdAt: '2026-12-01T00:00:00.000Z',
        updatedAt: '2026-12-01T00:00:00.000Z',
      },
      tombstones: createEmptyTombstones(),
    });

    await createOrCoalescePost(handle.db, {
      authorId: alice.id,
      input: {
        type: 'book_finished',
        libraryId: 'lib-alice',
        libraryBookId: 'book-temp',
        book: DUNE_SNAPSHOT,
        payload: {
          type: 'book_finished',
          startedAt: null,
          finishedAt: '2026-12-30T00:00:00.000Z',
          pageCount: 400,
        },
        note: 'All-time favorite',
      },
    });

    // Delete the book from Alice's cloud library
    await saveCloudLibraryForUser(handle.db, {
      userId: alice.id,
      baseRevision: 1,
      library: {
        id: 'lib-alice',
        ownerId: alice.id,
        name: 'Alice Library',
        cases: [],
        books: [],
        createdAt: '2026-12-01T00:00:00.000Z',
        updatedAt: '2026-12-30T01:00:00.000Z',
      },
      tombstones: { cases: {}, shelves: {}, books: { 'book-temp': '2026-12-30T01:00:00.000Z' } },
    });

    const feed = await listFeedPosts(handle.db, { viewerId: alice.id });
    expect(feed.posts).toHaveLength(1);
    expect(feed.posts[0]!.book).toEqual(DUNE_SNAPSHOT);
    expect(feed.posts[0]!.note).toBe('All-time favorite');
  });

  it('adds/removes reactions, hydrates counts in feed/profile, and supports 2-level threaded comments with permissions', async () => {
    const carol = await createUser(handle.db, 'sub-carol', 'carol', 'public');
    await followUser(handle.db, { followerId: bob.id, targetUser: alice });

    const created = await createOrCoalescePost(handle.db, {
      authorId: alice.id,
      input: {
        type: 'reading_progress',
        book: DUNE_SNAPSHOT,
        payload: {
          type: 'reading_progress',
          from: null,
          to: { unit: 'page', current: 200, total: 400 },
          deltaPages: 50,
          deltaPct: 13,
        },
        visibility: 'followers',
      },
    });
    const postId = created.post.id;

    // Carol does not follow Alice, so she cannot react or comment on a followers-only post
    expect(
      await addPostReaction(handle.db, {
        postId,
        userId: carol.id,
        reaction: 'heart',
      }),
    ).toEqual({ ok: false, code: 'FORBIDDEN' });
    expect(
      await listPostComments(handle.db, { postId, viewerId: carol.id }),
    ).toEqual({ ok: false, code: 'FORBIDDEN' });

    // Bob reacts with heart and fire (idempotent add)
    await addPostReaction(handle.db, { postId, userId: bob.id, reaction: 'heart' });
    await addPostReaction(handle.db, { postId, userId: bob.id, reaction: 'heart' });
    const afterFire = await addPostReaction(handle.db, {
      postId,
      userId: bob.id,
      reaction: 'fire',
    });
    expect(afterFire.ok).toBe(true);
    if (!afterFire.ok) throw new Error('expected ok');
    expect(afterFire.reactions).toEqual([
      { reaction: 'heart', count: 1, viewerReacted: true },
      { reaction: 'fire', count: 1, viewerReacted: true },
    ]);

    // Feed hydrated for Alice shows viewerReacted=false, for Bob shows viewerReacted=true
    const aliceFeed = await listFeedPosts(handle.db, { viewerId: alice.id });
    expect(aliceFeed.posts[0]!.reactions).toEqual([
      { reaction: 'heart', count: 1, viewerReacted: false },
      { reaction: 'fire', count: 1, viewerReacted: false },
    ]);

    // Bob removes fire reaction
    const afterRemove = await removePostReaction(handle.db, {
      postId,
      userId: bob.id,
      reaction: 'fire',
    });
    expect(afterRemove).toEqual({
      ok: true,
      reactions: [{ reaction: 'heart', count: 1, viewerReacted: true }],
    });

    // Threaded comments: Bob posts root, Alice replies, Bob replies to Alice's reply (preserving exact parent)
    const c1 = await createPostComment(handle.db, {
      postId,
      authorId: bob.id,
      body: 'Awesome pace!',
    });
    expect(c1.ok).toBe(true);
    if (!c1.ok) throw new Error('expected ok');

    const c2 = await createPostComment(handle.db, {
      postId,
      authorId: alice.id,
      body: 'Thanks Bob!',
      parentCommentId: c1.comment.id,
    });
    expect(c2.ok).toBe(true);
    if (!c2.ok) throw new Error('expected ok');
    expect(c2.comment.parentCommentId).toBe(c1.comment.id);

    const c3 = await createPostComment(handle.db, {
      postId,
      authorId: bob.id,
      body: 'Keep going!',
      parentCommentId: c2.comment.id,
    });
    expect(c3.ok).toBe(true);
    if (!c3.ok) throw new Error('expected ok');
    expect(c3.comment.parentCommentId).toBe(c2.comment.id);
    expect(c3.commentCount).toBe(3);

    const userPosts = await listUserPosts(handle.db, {
      targetUserId: alice.id,
      viewerId: bob.id,
      followStatus: 'accepted',
    });
    expect(userPosts.posts[0]!.commentCount).toBe(3);

    // Carol cannot delete Bob's comment
    expect(
      await softDeletePostComment(handle.db, {
        postId,
        commentId: c1.comment.id,
        actorId: carol.id,
      }),
    ).toEqual({ ok: false, code: 'FORBIDDEN' });

    // Post author (Alice) can delete root comment, cascading to replies
    const deleted = await softDeletePostComment(handle.db, {
      postId,
      commentId: c1.comment.id,
      actorId: alice.id,
    });
    expect(deleted).toEqual({ ok: true, commentCount: 0, topComment: null });
  });

  it('hydrates topComment only when at least one comment is liked and updates on like/unlike', async () => {
    await followUser(handle.db, { followerId: bob.id, targetUser: alice });
    const created = await createOrCoalescePost(handle.db, {
      authorId: alice.id,
      input: {
        type: 'book_started',
        book: DUNE_SNAPSHOT,
        payload: { type: 'book_started', fromStatus: 'unread' },
      },
    });
    const postId = created.post.id;

    const c1 = await createPostComment(handle.db, {
      postId,
      authorId: bob.id,
      body: 'First comment',
      now: '2026-12-30T10:00:00.000Z',
    });
    const c2 = await createPostComment(handle.db, {
      postId,
      authorId: alice.id,
      body: 'Second comment',
      now: '2026-12-30T10:01:00.000Z',
    });
    if (!c1.ok || !c2.ok) throw new Error('expected ok');

    // No liked comments -> topComment is null
    const feedBefore = await listFeedPosts(handle.db, { viewerId: bob.id });
    expect(feedBefore.posts[0]!.topComment).toBeNull();

    // Like c2 -> topComment is c2
    const liked = await likePostComment(handle.db, {
      postId,
      commentId: c2.comment.id,
      userId: bob.id,
    });
    expect(liked.ok).toBe(true);
    if (!liked.ok) throw new Error('expected ok');
    expect(liked.likeCount).toBe(1);
    expect(liked.viewerLiked).toBe(true);
    expect(liked.topComment?.id).toBe(c2.comment.id);

    const feedAfterLike = await listFeedPosts(handle.db, { viewerId: bob.id });
    expect(feedAfterLike.posts[0]!.topComment?.id).toBe(c2.comment.id);
    expect(feedAfterLike.posts[0]!.topComment?.likeCount).toBe(1);

    // Unlike c2 -> topComment returns to null
    const unliked = await unlikePostComment(handle.db, {
      postId,
      commentId: c2.comment.id,
      userId: bob.id,
    });
    expect(unliked).toEqual({
      ok: true,
      commentId: c2.comment.id,
      likeCount: 0,
      viewerLiked: false,
      topComment: null,
    });
  });
});
