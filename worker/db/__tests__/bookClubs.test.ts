import { afterEach, describe, expect, it } from 'vitest';
import type { ClubBookSnapshot } from '../../../src/domain/bookClubs';
import {
  acceptClubInvite,
  addClubPostReaction,
  clearClubActiveBook,
  createClub,
  createClubPost,
  createClubPostReply,
  declineClubInvite,
  deleteClub,
  deleteClubPost,
  deleteClubPostReply,
  getClubDetail,
  getClubHub,
  getClubInvitePreview,
  inviteUserToClub,
  joinClubByInviteCode,
  joinPublicClub,
  leaveClub,
  likeClubReply,
  listClubMembers,
  listClubPostReplies,
  listClubPosts,
  listClubReads,
  listIncomingClubInvites,
  removeClubMember,
  removeClubPostReaction,
  rotateClubInviteLink,
  setClubActiveBook,
  unlikeClubReply,
  updateClub,
  updateClubActiveBook,
  updateClubPost,
} from '../bookClubs';
import { completeUserOnboarding, findOrCreateOAuthUser } from '../users';
import { createTestSqliteD1 } from '../../test/sqliteD1';

const DUNE: ClubBookSnapshot = {
  workKey: '/works/OL893415W',
  isbn13: '9780441172719',
  title: 'Dune',
  authors: ['Frank Herbert'],
  coverUrl: 'https://covers.openlibrary.org/b/isbn/9780441172719-M.jpg',
  publishedYear: 1965,
  pageCount: 412,
};

const MESSIAH: ClubBookSnapshot = {
  workKey: '/works/OL893420W',
  isbn13: '9780593098233',
  title: 'Dune Messiah',
  authors: ['Frank Herbert'],
  coverUrl: null,
  publishedYear: 1969,
  pageCount: 256,
};

async function createOnboardedUser(
  db: D1Database,
  opts: { email: string; sub: string; handle: string; displayName: string },
): Promise<string> {
  const { user } = await findOrCreateOAuthUser(db, {
    provider: 'google',
    providerSubject: opts.sub,
    email: opts.email,
    emailVerified: true,
    displayName: opts.displayName,
    avatarUrl: null,
  });
  const onboarded = await completeUserOnboarding(db, {
    userId: user.id,
    handle: opts.handle,
    visibility: 'public',
    displayName: opts.displayName,
  });
  if (!onboarded.ok) {
    throw new Error(`Failed to onboard ${opts.handle}`);
  }
  return onboarded.user.id;
}

describe('worker/db/bookClubs', () => {
  const closers: Array<() => void> = [];

  afterEach(() => {
    while (closers.length > 0) {
      closers.pop()?.();
    }
  });

  function setupDb(): D1Database {
    const { db, close } = createTestSqliteD1();
    closers.push(close);
    return db;
  }

  it('creates public and private clubs, handles slug collisions, and enforces fail-closed privacy', async () => {
    const db = setupDb();
    const aliceId = await createOnboardedUser(db, {
      email: 'alice@example.com',
      sub: 'sub-alice',
      handle: 'alice',
      displayName: 'Alice',
    });
    const bobId = await createOnboardedUser(db, {
      email: 'bob@example.com',
      sub: 'sub-bob',
      handle: 'bob',
      displayName: 'Bob',
    });

    const pub1 = await createClub(db, {
      ownerId: aliceId,
      name: 'Sci-Fi Readers',
      description: 'Monthly sci-fi picks',
      visibility: 'public',
      now: '2026-12-01T10:00:00.000Z',
    });
    expect(pub1.ok).toBe(true);
    if (!pub1.ok) return;
    expect(pub1.club.slug).toBe('sci-fi-readers');
    expect(pub1.club.inviteCode).toBeNull();
    expect(pub1.club.viewerRole).toBe('owner');
    expect(pub1.club.memberCount).toBe(1);

    // Derived slug collision appends a short random suffix
    const pub2 = await createClub(db, {
      ownerId: bobId,
      name: 'Sci-Fi Readers',
      description: 'Another group',
      visibility: 'public',
      now: '2026-12-01T11:00:00.000Z',
    });
    expect(pub2.ok).toBe(true);
    if (!pub2.ok) return;
    expect(pub2.club.slug).toMatch(/^sci-fi-readers-[a-f0-9]{6}$/);

    // Explicit custom slug conflict returns SLUG_TAKEN
    const conflict = await createClub(db, {
      ownerId: bobId,
      name: 'Duplicate',
      description: '',
      visibility: 'public',
      customSlug: 'sci-fi-readers',
    });
    expect(conflict).toEqual({ ok: false, code: 'SLUG_TAKEN' });

    // Private club generates inviteCode visible only to owner
    const priv = await createClub(db, {
      ownerId: aliceId,
      name: 'Secret Folio',
      description: 'Invite only',
      visibility: 'private',
      now: '2026-12-01T12:00:00.000Z',
    });
    expect(priv.ok).toBe(true);
    if (!priv.ok) return;
    expect(priv.club.inviteCode).toBeTruthy();

    // Non-member Bob cannot see private club in Discover or getClubDetail
    const bobHub = await getClubHub(db, { viewerId: bobId });
    expect(bobHub.discoverClubs.map((c) => c.slug)).not.toContain('secret-folio');
    expect(bobHub.discoverClubs.map((c) => c.slug)).toContain('sci-fi-readers');

    const bobPrivDetail = await getClubDetail(db, {
      slugOrId: 'secret-folio',
      viewerId: bobId,
    });
    expect(bobPrivDetail).toBeNull();

    // Non-member cannot join private club via joinPublicClub
    const bobJoinPriv = await joinPublicClub(db, {
      slugOrId: 'secret-folio',
      userId: bobId,
    });
    expect(bobJoinPriv).toEqual({ ok: false, code: 'NOT_FOUND' });
  });

  it('supports direct invites, invite links, rotation, and member management', async () => {
    const db = setupDb();
    const aliceId = await createOnboardedUser(db, {
      email: 'alice@example.com',
      sub: 'sub-alice',
      handle: 'alice',
      displayName: 'Alice',
    });
    const bobId = await createOnboardedUser(db, {
      email: 'bob@example.com',
      sub: 'sub-bob',
      handle: 'bob',
      displayName: 'Bob',
    });
    const carolId = await createOnboardedUser(db, {
      email: 'carol@example.com',
      sub: 'sub-carol',
      handle: 'carol',
      displayName: 'Carol',
    });

    const created = await createClub(db, {
      ownerId: aliceId,
      name: 'Midnight Circle',
      description: '',
      visibility: 'private',
    });
    if (!created.ok) throw new Error('Expected club');
    const code1 = created.club.inviteCode!;

    // Invite Bob by handle
    const invBob = await inviteUserToClub(db, {
      slugOrId: created.club.slug,
      inviterId: aliceId,
      targetHandle: '@bob',
    });
    expect(invBob.ok).toBe(true);
    if (!invBob.ok) return;

    // Duplicate pending invite is rejected
    const dupInv = await inviteUserToClub(db, {
      slugOrId: created.club.slug,
      inviterId: aliceId,
      targetHandle: 'bob',
    });
    expect(dupInv).toEqual({ ok: false, code: 'INVITE_ALREADY_PENDING' });

    const bobIncoming = await listIncomingClubInvites(db, bobId);
    expect(bobIncoming).toHaveLength(1);
    expect(bobIncoming[0]!.id).toBe(invBob.invite.id);

    // Bob accepts invite -> becomes member, but inviteCode is NOT exposed to non-owner member
    const accepted = await acceptClubInvite(db, {
      inviteId: invBob.invite.id,
      userId: bobId,
    });
    expect(accepted.ok).toBe(true);
    if (!accepted.ok) return;
    expect(accepted.club.viewerRole).toBe('member');
    expect(accepted.club.inviteCode).toBeNull();
    expect(accepted.club.memberCount).toBe(2);

    // Carol previews and joins via invite link
    const preview = await getClubInvitePreview(db, {
      inviteCode: code1,
      viewerId: carolId,
    });
    expect(preview).not.toBeNull();
    expect(preview!.isMember).toBe(false);

    const carolJoined = await joinClubByInviteCode(db, {
      inviteCode: code1,
      userId: carolId,
    });
    expect(carolJoined.ok).toBe(true);

    // Rotate invite link -> old code no longer works
    const rotated = await rotateClubInviteLink(db, {
      slugOrId: created.club.slug,
      actorId: aliceId,
    });
    expect(rotated.ok).toBe(true);
    if (!rotated.ok) return;
    expect(rotated.club.inviteCode).not.toBe(code1);

    const oldPreview = await getClubInvitePreview(db, {
      inviteCode: code1,
      viewerId: null,
    });
    expect(oldPreview).toBeNull();

    // Owner cannot leave
    const ownerLeave = await leaveClub(db, {
      slugOrId: created.club.slug,
      userId: aliceId,
    });
    expect(ownerLeave).toEqual({ ok: false, code: 'OWNER_CANNOT_LEAVE' });

    // Owner removes Carol
    const removed = await removeClubMember(db, {
      slugOrId: created.club.slug,
      actorId: aliceId,
      targetHandleOrId: 'carol',
    });
    expect(removed).toEqual({ ok: true });

    const members = await listClubMembers(db, {
      slugOrId: created.club.slug,
      viewerId: aliceId,
    });
    expect(members.ok).toBe(true);
    if (!members.ok) return;
    expect(members.members.map((m) => m.user.handle)).toEqual(['alice', 'bob']);

    // Invite Carol again and decline
    const invCarol = await inviteUserToClub(db, {
      slugOrId: created.club.slug,
      inviterId: aliceId,
      targetHandle: 'carol',
    });
    expect(invCarol.ok).toBe(true);
    if (!invCarol.ok) return;
    const declined = await declineClubInvite(db, {
      inviteId: invCarol.invite.id,
      userId: carolId,
    });
    expect(declined).toEqual({ ok: true });
    expect(await listIncomingClubInvites(db, carolId)).toHaveLength(0);
  });

  it('rotates active books atomically, tracks past reads, and supports posts + nested replies', async () => {
    const db = setupDb();
    const aliceId = await createOnboardedUser(db, {
      email: 'alice@example.com',
      sub: 'sub-alice',
      handle: 'alice',
      displayName: 'Alice',
    });
    const bobId = await createOnboardedUser(db, {
      email: 'bob@example.com',
      sub: 'sub-bob',
      handle: 'bob',
      displayName: 'Bob',
    });

    const created = await createClub(db, {
      ownerId: aliceId,
      name: 'Arrakis Book Club',
      description: 'Reading Frank Herbert',
      visibility: 'public',
      now: '2026-12-01T10:00:00.000Z',
    });
    if (!created.ok) throw new Error('Expected club');
    await joinPublicClub(db, { slugOrId: created.club.slug, userId: bobId });

    // Set first active book
    const read1 = await setClubActiveBook(db, {
      slugOrId: created.club.slug,
      actorId: aliceId,
      book: DUNE,
      pacingNote: 'Chapters 1-10 this week',
      targetFinishDate: '2026-12-20',
      now: '2026-12-01T11:00:00.000Z',
    });
    expect(read1.ok).toBe(true);
    if (!read1.ok) return;

    const updatedRead1 = await updateClubActiveBook(db, {
      slugOrId: created.club.slug,
      actorId: aliceId,
      input: { pacingNote: 'Chapters 1-15 this week' },
    });
    expect(updatedRead1.ok).toBe(true);
    if (!updatedRead1.ok) return;
    expect(updatedRead1.read.pacingNote).toBe('Chapters 1-15 this week');

    // Bob creates a post linked to active read
    const post1 = await createClubPost(db, {
      slugOrId: created.club.slug,
      authorId: bobId,
      input: { body: 'Loved the gom jabbar scene!', containsSpoilers: true },
      now: '2026-12-01T12:00:00.000Z',
    });
    expect(post1.ok).toBe(true);
    if (!post1.ok) return;
    expect(post1.post.read?.id).toBe(read1.read.id);

    // Rotate active book to Dune Messiah
    const read2 = await setClubActiveBook(db, {
      slugOrId: created.club.slug,
      actorId: aliceId,
      book: MESSIAH,
      pacingNote: null,
      targetFinishDate: null,
      previousReadStatus: 'completed',
      now: '2026-12-02T10:00:00.000Z',
    });
    expect(read2.ok).toBe(true);
    if (!read2.ok) return;

    const reads = await listClubReads(db, {
      slugOrId: created.club.slug,
      viewerId: aliceId,
    });
    expect(reads.ok).toBe(true);
    if (!reads.ok) return;
    expect(reads.reads).toHaveLength(2);
    expect(reads.reads[0]!.status).toBe('active');
    expect(reads.reads[1]!.status).toBe('completed');
    expect(reads.reads[1]!.endedAt).toBe('2026-12-02T10:00:00.000Z');

    // Post on new active read
    const post2 = await createClubPost(db, {
      slugOrId: created.club.slug,
      authorId: aliceId,
      input: { body: 'Starting Messiah today!' },
      now: '2026-12-02T11:00:00.000Z',
    });
    expect(post2.ok).toBe(true);
    if (!post2.ok) return;

    // Filter posts by active read
    const activePosts = await listClubPosts(db, {
      slugOrId: created.club.slug,
      viewerId: bobId,
      readId: 'active',
    });
    expect(activePosts.ok).toBe(true);
    if (!activePosts.ok) return;
    expect(activePosts.page.posts).toHaveLength(1);
    expect(activePosts.page.posts[0]!.id).toBe(post2.post.id);

    // Nested replies
    const r1 = await createClubPostReply(db, {
      slugOrId: created.club.slug,
      postId: post1.post.id,
      authorId: aliceId,
      input: { body: 'Agreed, intense opening.' },
      now: '2026-12-02T12:00:00.000Z',
    });
    expect(r1.ok).toBe(true);
    if (!r1.ok) return;

    const r2 = await createClubPostReply(db, {
      slugOrId: created.club.slug,
      postId: post1.post.id,
      authorId: bobId,
      input: { body: 'Right?!', parentReplyId: r1.reply.id },
      now: '2026-12-02T12:05:00.000Z',
    });
    expect(r2.ok).toBe(true);

    const replies = await listClubPostReplies(db, {
      slugOrId: created.club.slug,
      postId: post1.post.id,
      viewerId: aliceId,
    });
    expect(replies.ok).toBe(true);
    if (!replies.ok) return;
    expect(replies.replies).toHaveLength(2);
    expect(replies.replies[1]!.parentReplyId).toBe(r1.reply.id);

    // Owner moderation: Alice deletes Bob's reply and Bob's post
    expect(
      await deleteClubPostReply(db, {
        slugOrId: created.club.slug,
        replyId: r2.ok ? r2.reply.id : '',
        actorId: aliceId,
      }),
    ).toEqual({ ok: true, replyCount: 1 });

    // Alice cannot edit Bob's post, only delete it
    expect(
      await updateClubPost(db, {
        slugOrId: created.club.slug,
        postId: post1.post.id,
        actorId: aliceId,
        input: { body: 'Hijack' },
      }),
    ).toEqual({ ok: false, code: 'FORBIDDEN' });

    expect(
      await deleteClubPost(db, {
        slugOrId: created.club.slug,
        postId: post1.post.id,
        actorId: aliceId,
      }),
    ).toEqual({ ok: true });

    // Clear active book & delete club
    const clearRes = await clearClubActiveBook(db, {
      slugOrId: created.club.slug,
      actorId: aliceId,
      status: 'archived',
    });
    expect(clearRes.ok).toBe(true);
    if (clearRes.ok) {
      expect(clearRes.club.activeRead).toBeNull();
    }

    const detailAfterClear = await getClubDetail(db, {
      slugOrId: created.club.slug,
      viewerId: aliceId,
    });
    expect(detailAfterClear?.activeRead).toBeNull();
    expect(detailAfterClear?.pastReadCount).toBe(2);

    // Update visibility public -> private generates inviteCode
    const madePrivate = await updateClub(db, {
      slugOrId: created.club.slug,
      actorId: aliceId,
      visibility: 'private',
    });
    expect(madePrivate.ok).toBe(true);
    if (madePrivate.ok) {
      expect(madePrivate.club.inviteCode).toBeTruthy();
    }

    expect(
      await deleteClub(db, { slugOrId: created.club.slug, actorId: aliceId }),
    ).toEqual({ ok: true });
    expect(
      await getClubDetail(db, { slugOrId: created.club.slug, viewerId: aliceId }),
    ).toBeNull();
  });

  it('supports post reactions and reply likes with fail-closed privacy', async () => {
    const db = setupDb();
    const aliceId = await createOnboardedUser(db, {
      email: 'alice@example.com',
      sub: 'sub-alice',
      handle: 'alice',
      displayName: 'Alice',
    });
    const bobId = await createOnboardedUser(db, {
      email: 'bob@example.com',
      sub: 'sub-bob',
      handle: 'bob',
      displayName: 'Bob',
    });

    const priv = await createClub(db, {
      ownerId: aliceId,
      name: 'Private Circle',
      description: '',
      visibility: 'private',
    });
    if (!priv.ok) throw new Error('Expected club');

    const post = await createClubPost(db, {
      slugOrId: priv.club.slug,
      authorId: aliceId,
      input: { body: 'Thoughts on Chapter 1' },
    });
    if (!post.ok) throw new Error('Expected post');

    const reply = await createClubPostReply(db, {
      slugOrId: priv.club.slug,
      postId: post.post.id,
      authorId: aliceId,
      input: { body: 'Opening reply' },
    });
    if (!reply.ok) throw new Error('Expected reply');

    // Non-member Bob gets NOT_FOUND on private club reaction and reply like
    expect(
      await addClubPostReaction(db, {
        slugOrId: priv.club.slug,
        postId: post.post.id,
        userId: bobId,
        reaction: 'heart',
      }),
    ).toEqual({ ok: false, code: 'NOT_FOUND' });

    expect(
      await likeClubReply(db, {
        slugOrId: priv.club.slug,
        replyId: reply.reply.id,
        userId: bobId,
      }),
    ).toEqual({ ok: false, code: 'NOT_FOUND' });

    // Alice reacts with heart + fire, and likes reply
    const heartRes = await addClubPostReaction(db, {
      slugOrId: priv.club.slug,
      postId: post.post.id,
      userId: aliceId,
      reaction: 'heart',
    });
    expect(heartRes).toEqual({
      ok: true,
      result: {
        postId: post.post.id,
        reactions: [{ reaction: 'heart', count: 1, viewerReacted: true }],
      },
    });

    const fireRes = await addClubPostReaction(db, {
      slugOrId: priv.club.slug,
      postId: post.post.id,
      userId: aliceId,
      reaction: 'fire',
    });
    expect(fireRes.ok).toBe(true);
    if (fireRes.ok) {
      expect(fireRes.result.reactions).toHaveLength(2);
    }

    const postsPage = await listClubPosts(db, {
      slugOrId: priv.club.slug,
      viewerId: aliceId,
    });
    expect(postsPage.ok).toBe(true);
    if (postsPage.ok) {
      expect(postsPage.page.posts[0]!.reactions).toHaveLength(2);
    }

    const removeHeart = await removeClubPostReaction(db, {
      slugOrId: priv.club.slug,
      postId: post.post.id,
      userId: aliceId,
      reaction: 'heart',
    });
    expect(removeHeart).toEqual({
      ok: true,
      result: {
        postId: post.post.id,
        reactions: [{ reaction: 'fire', count: 1, viewerReacted: true }],
      },
    });

    const likeRes = await likeClubReply(db, {
      slugOrId: priv.club.slug,
      replyId: reply.reply.id,
      userId: aliceId,
    });
    expect(likeRes).toEqual({
      ok: true,
      result: { replyId: reply.reply.id, likeCount: 1, viewerLiked: true },
    });

    const repliesRes = await listClubPostReplies(db, {
      slugOrId: priv.club.slug,
      postId: post.post.id,
      viewerId: aliceId,
    });
    expect(repliesRes.ok).toBe(true);
    if (repliesRes.ok) {
      expect(repliesRes.replies[0]!.likeCount).toBe(1);
      expect(repliesRes.replies[0]!.viewerLiked).toBe(true);
    }

    const unlikeRes = await unlikeClubReply(db, {
      slugOrId: priv.club.slug,
      replyId: reply.reply.id,
      userId: aliceId,
    });
    expect(unlikeRes).toEqual({
      ok: true,
      result: { replyId: reply.reply.id, likeCount: 0, viewerLiked: false },
    });
  });
});
