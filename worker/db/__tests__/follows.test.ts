import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createEmptyTombstones } from '../../../src/domain/sync';
import { canViewUserContent } from '../../auth/permissions';
import { createTestSqliteD1, type TestSqliteD1Handle } from '../../test/sqliteD1';
import {
  acceptAllPendingFollowRequests,
  acceptFollowRequest,
  completeUserOnboarding,
  findOrCreateOAuthUser,
  followUser,
  getActiveBookCountForUser,
  getFollowCounts,
  getFollowStatus,
  listFollowers,
  listFollowing,
  listIncomingFollowRequests,
  listOutgoingFollowRequests,
  rejectFollowRequest,
  removeFollower,
  saveCloudLibraryForUser,
  searchOnboardedUsers,
  unfollowUser,
  updateUserProfile,
  type UserRow,
} from '../index';

async function createOnboardedUser(
  db: D1Database,
  params: { subject: string; handle: string; displayName: string; visibility: 'public' | 'private' },
): Promise<UserRow> {
  const { user } = await findOrCreateOAuthUser(db, {
    provider: 'google',
    providerSubject: params.subject,
    displayName: params.displayName,
  });
  const res = await completeUserOnboarding(db, {
    userId: user.id,
    handle: params.handle,
    displayName: params.displayName,
    visibility: params.visibility,
  });
  if (!res.ok) throw new Error(`Failed onboarding ${params.handle}`);
  return res.user;
}

describe('worker/db/follows & worker/auth/permissions', () => {
  let handle: TestSqliteD1Handle;
  let alice: UserRow;
  let bobPrivate: UserRow;
  let charlieUnderscore: UserRow;

  beforeEach(async () => {
    handle = createTestSqliteD1();
    alice = await createOnboardedUser(handle.db, {
      subject: 'sub-alice',
      handle: 'alice',
      displayName: 'Alice Reader',
      visibility: 'public',
    });
    bobPrivate = await createOnboardedUser(handle.db, {
      subject: 'sub-bob',
      handle: 'bob_private',
      displayName: 'Bob Private',
      visibility: 'private',
    });
    charlieUnderscore = await createOnboardedUser(handle.db, {
      subject: 'sub-charlie',
      handle: 'charlie_100%',
      displayName: 'Charlie 100%',
      visibility: 'public',
    });
    // Un-onboarded user should not appear in search
    await findOrCreateOAuthUser(handle.db, {
      provider: 'google',
      providerSubject: 'sub-unonboarded',
      displayName: 'New Reader',
    });
  });

  afterEach(() => {
    handle.close();
  });

  it('searchOnboardedUsers excludes self/un-onboarded and escapes LIKE wildcards', async () => {
    const allForAlice = await searchOnboardedUsers(handle.db, { viewerId: alice.id });
    expect(allForAlice.map((u) => u.handle).sort()).toEqual(['bob_private', 'charlie_100%']);

    // Searching literal '_' should match bob_private & charlie_100% (or '%' only charlie_100%), not alice
    const percentMatches = await searchOnboardedUsers(handle.db, {
      query: '%',
      viewerId: alice.id,
    });
    expect(percentMatches.map((u) => u.handle)).toEqual(['charlie_100%']);

    const underscoreMatches = await searchOnboardedUsers(handle.db, {
      query: '_',
      viewerId: null,
    });
    expect(underscoreMatches.map((u) => u.handle).sort()).toEqual(['bob_private', 'charlie_100%']);
  });

  it('enforces public vs private follow semantics and never downgrades accepted follows', async () => {
    // Alice follows public Charlie -> immediate 'following'
    const followCharlie = await followUser(handle.db, {
      followerId: alice.id,
      targetUser: charlieUnderscore,
    });
    expect(followCharlie).toEqual({ handle: 'charlie_100%', relationship: 'following' });
    expect(await getFollowStatus(handle.db, alice.id, charlieUnderscore.id)).toBe('accepted');

    // Even if Charlie switches to private, existing accepted follow is NOT downgraded
    const updatedCharlieRes = await updateUserProfile(handle.db, {
      userId: charlieUnderscore.id,
      visibility: 'private',
    });
    if (!updatedCharlieRes.ok) throw new Error('expected ok');
    const reFollowCharlie = await followUser(handle.db, {
      followerId: alice.id,
      targetUser: updatedCharlieRes.user,
    });
    expect(reFollowCharlie).toEqual({ handle: 'charlie_100%', relationship: 'following' });

    // Alice follows private Bob -> 'pending'
    const followBob = await followUser(handle.db, {
      followerId: alice.id,
      targetUser: bobPrivate,
    });
    expect(followBob).toEqual({ handle: 'bob_private', relationship: 'pending' });
    expect(await getFollowStatus(handle.db, alice.id, bobPrivate.id)).toBe('pending');
  });

  it('handles request accept, reject, acceptAllPendingFollowRequests, removeFollower, and counts', async () => {
    await followUser(handle.db, { followerId: alice.id, targetUser: bobPrivate });
    await followUser(handle.db, { followerId: charlieUnderscore.id, targetUser: bobPrivate });

    const requests = await listIncomingFollowRequests(handle.db, bobPrivate.id);
    expect(requests.map((r) => r.follower.handle).sort()).toEqual(['alice', 'charlie_100%']);

    const aliceOutgoing = await listOutgoingFollowRequests(handle.db, alice.id);
    expect(aliceOutgoing.map((r) => r.followee.handle)).toEqual(['bob_private']);
    expect(aliceOutgoing[0]?.followee.relationship).toBe('pending');

    // Reject Charlie
    expect(
      await rejectFollowRequest(handle.db, {
        followeeId: bobPrivate.id,
        followerId: charlieUnderscore.id,
      }),
    ).toBe(true);
    expect(
      await rejectFollowRequest(handle.db, {
        followeeId: bobPrivate.id,
        followerId: charlieUnderscore.id,
      }),
    ).toBe(false);

    // Before acceptance, Bob's search does NOT mark Alice as followsViewer
    const beforeAcceptSearch = await searchOnboardedUsers(handle.db, {
      query: 'alice',
      viewerId: bobPrivate.id,
    });
    expect(beforeAcceptSearch[0]?.followsViewer).toBe(false);

    // Accept Alice
    expect(
      await acceptFollowRequest(handle.db, {
        followeeId: bobPrivate.id,
        followerId: alice.id,
      }),
    ).toBe(true);

    // After acceptance, Bob's search marks Alice as followsViewer: true
    const afterAcceptSearch = await searchOnboardedUsers(handle.db, {
      query: 'alice',
      viewerId: bobPrivate.id,
    });
    expect(afterAcceptSearch[0]?.followsViewer).toBe(true);

    expect(await getFollowCounts(handle.db, bobPrivate.id)).toEqual({
      followerCount: 1,
      followingCount: 0,
    });
    expect((await listFollowers(handle.db, bobPrivate.id)).map((u) => u.handle)).toEqual(['alice']);
    expect((await listFollowing(handle.db, alice.id)).map((u) => u.handle)).toEqual(['bob_private']);

    // Remove follower Alice
    expect(
      await removeFollower(handle.db, { followeeId: bobPrivate.id, followerId: alice.id }),
    ).toBe(true);
    expect(await getFollowStatus(handle.db, alice.id, bobPrivate.id)).toBe('none');

    // Bulk accept pending requests
    await followUser(handle.db, { followerId: alice.id, targetUser: bobPrivate });
    await followUser(handle.db, { followerId: charlieUnderscore.id, targetUser: bobPrivate });
    expect(await acceptAllPendingFollowRequests(handle.db, bobPrivate.id)).toBe(2);
    expect(await getFollowCounts(handle.db, bobPrivate.id)).toEqual({
      followerCount: 2,
      followingCount: 0,
    });

    // Unfollow
    expect(await unfollowUser(handle.db, { followerId: alice.id, followeeId: bobPrivate.id })).toEqual({
      removed: true,
      relationship: 'none',
    });
  });

  it('getActiveBookCountForUser excludes soft-deleted books and canViewUserContent enforces privacy', async () => {
    await saveCloudLibraryForUser(handle.db, {
      userId: bobPrivate.id,
      baseRevision: 0,
      library: {
        id: 'lib-bob',
        ownerId: bobPrivate.id,
        name: 'Bob Library',
        cases: [],
        books: [
          {
            id: 'b1',
            isbn13: null,
            isbn10: null,
            title: 'Active Book',
            authors: ['Author'],
            coverUrl: null,
            publishedYear: null,
            pageCount: null,
            placement: null,
            reading: { status: 'unread', progress: null, startedAt: null, finishedAt: null, updatedAt: null },
            addedAt: '2026-12-01T00:00:00.000Z',
          },
          {
            id: 'b2',
            isbn13: null,
            isbn10: null,
            title: 'To Delete',
            authors: ['Author'],
            coverUrl: null,
            publishedYear: null,
            pageCount: null,
            placement: null,
            reading: { status: 'unread', progress: null, startedAt: null, finishedAt: null, updatedAt: null },
            addedAt: '2026-12-01T00:00:00.000Z',
          },
        ],
        createdAt: '2026-12-01T00:00:00.000Z',
        updatedAt: '2026-12-01T00:00:00.000Z',
      },
      tombstones: createEmptyTombstones(),
    });

    // Soft delete b2
    await saveCloudLibraryForUser(handle.db, {
      userId: bobPrivate.id,
      baseRevision: 1,
      library: {
        id: 'lib-bob',
        ownerId: bobPrivate.id,
        name: 'Bob Library',
        cases: [],
        books: [
          {
            id: 'b1',
            isbn13: null,
            isbn10: null,
            title: 'Active Book',
            authors: ['Author'],
            coverUrl: null,
            publishedYear: null,
            pageCount: null,
            placement: null,
            reading: { status: 'unread', progress: null, startedAt: null, finishedAt: null, updatedAt: null },
            addedAt: '2026-12-01T00:00:00.000Z',
          },
        ],
        createdAt: '2026-12-01T00:00:00.000Z',
        updatedAt: '2026-12-02T00:00:00.000Z',
      },
      tombstones: { cases: {}, shelves: {}, books: { b2: '2026-12-02T00:00:00.000Z' } },
    });

    expect(await getActiveBookCountForUser(handle.db, bobPrivate.id)).toBe(1);

    // canViewUserContent matrix
    expect(
      canViewUserContent({
        viewerId: bobPrivate.id,
        targetUserId: bobPrivate.id,
        targetVisibility: 'private',
        followStatus: 'none',
      }),
    ).toBe(true);
    expect(
      canViewUserContent({
        viewerId: null,
        targetUserId: alice.id,
        targetVisibility: 'public',
        followStatus: 'none',
      }),
    ).toBe(true);
    expect(
      canViewUserContent({
        viewerId: null,
        targetUserId: bobPrivate.id,
        targetVisibility: 'private',
        followStatus: 'none',
      }),
    ).toBe(false);
    expect(
      canViewUserContent({
        viewerId: alice.id,
        targetUserId: bobPrivate.id,
        targetVisibility: 'private',
        followStatus: 'pending',
      }),
    ).toBe(false);
    expect(
      canViewUserContent({
        viewerId: alice.id,
        targetUserId: bobPrivate.id,
        targetVisibility: 'private',
        followStatus: 'accepted',
      }),
    ).toBe(true);
  });
});
