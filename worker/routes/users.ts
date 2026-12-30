import { Hono } from 'hono';
import { normalizeHandle } from '../../src/domain/auth';
import { getReadingStats } from '../../src/domain/libraryOperations';
import type { ReadingStats } from '../../src/domain/models';
import type {
  FollowActionResult,
  FollowRelationship,
  RemoteUserLibrary,
  UserProfileDetail,
} from '../../src/domain/social';
import { canViewUserContent } from '../auth/permissions';
import {
  decodeFeedCursor,
  findUserByHandle,
  followUser,
  getActiveBookCountForUser,
  getCloudLibraryForUser,
  getFollowCounts,
  getFollowStatus,
  listUserPosts,
  searchOnboardedUsers,
  unfollowUser,
  type UserRow,
} from '../db';
import type { AppBindings } from '../env';
import { ApiError, requireAuth } from '../middleware';

const EMPTY_READING_STATS: ReadingStats = {
  total: 0,
  unread: 0,
  reading: 0,
  read: 0,
  dnf: 0,
};

export const usersRoutes = new Hono<AppBindings>();

function mapRelationship(
  viewerId: string | null,
  targetUserId: string,
  followStatus: 'pending' | 'accepted' | 'none',
): FollowRelationship {
  if (viewerId !== null && viewerId === targetUserId) {
    return 'self';
  }
  if (followStatus === 'accepted') {
    return 'following';
  }
  if (followStatus === 'pending') {
    return 'pending';
  }
  return 'none';
}

async function resolveOnboardedUser(db: D1Database, rawHandle: string): Promise<UserRow> {
  const handle = normalizeHandle(rawHandle);
  if (!handle) {
    throw new ApiError(404, 'USER_NOT_FOUND', 'User not found');
  }
  const user = await findUserByHandle(db, handle);
  if (!user || !user.handle || !user.onboarded_at) {
    throw new ApiError(404, 'USER_NOT_FOUND', 'User not found');
  }
  return user;
}

async function buildProfileDetail(
  db: D1Database,
  targetUser: UserRow,
  viewerId: string | null,
): Promise<UserProfileDetail> {
  const [followStatus, reverseFollowStatus] =
    viewerId !== null && viewerId !== targetUser.id
      ? await Promise.all([
          getFollowStatus(db, viewerId, targetUser.id),
          getFollowStatus(db, targetUser.id, viewerId),
        ])
      : (['none', 'none'] as const);

  const canViewLibrary = canViewUserContent({
    viewerId,
    targetUserId: targetUser.id,
    targetVisibility: targetUser.visibility,
    followStatus,
  });

  const [counts, bookCount] = await Promise.all([
    getFollowCounts(db, targetUser.id),
    canViewLibrary ? getActiveBookCountForUser(db, targetUser.id) : Promise.resolve(null),
  ]);

  return {
    id: targetUser.id,
    handle: targetUser.handle!,
    displayName: targetUser.display_name,
    avatarUrl: targetUser.avatar_url,
    bio: targetUser.bio,
    visibility: targetUser.visibility,
    relationship: mapRelationship(viewerId, targetUser.id, followStatus),
    followsViewer: reverseFollowStatus === 'accepted',
    followerCount: counts.followerCount,
    followingCount: counts.followingCount,
    bookCount,
    canViewLibrary,
  };
}

usersRoutes.get('/search', async (c) => {
  const q = c.req.query('q') ?? '';
  const limitRaw = c.req.query('limit');

  let limit = 20;
  if (limitRaw !== undefined) {
    if (!/^\d+$/.test(limitRaw) || Number(limitRaw) < 1) {
      throw new ApiError(400, 'INVALID_LIMIT', 'limit must be a positive integer');
    }
    limit = Math.min(50, Number(limitRaw));
  }

  const viewerId = c.get('authUser')?.id ?? null;
  const users = await searchOnboardedUsers(c.env.DB, {
    query: q,
    viewerId,
    limit,
  });

  return c.json({ data: { users } }, 200);
});

usersRoutes.get('/:handle', async (c) => {
  const viewerId = c.get('authUser')?.id ?? null;
  const targetUser = await resolveOnboardedUser(c.env.DB, c.req.param('handle'));
  const profile = await buildProfileDetail(c.env.DB, targetUser, viewerId);

  return c.json({ data: { profile } }, 200);
});

usersRoutes.get('/:handle/library', async (c) => {
  const viewerId = c.get('authUser')?.id ?? null;
  const targetUser = await resolveOnboardedUser(c.env.DB, c.req.param('handle'));
  const profile = await buildProfileDetail(c.env.DB, targetUser, viewerId);

  if (!profile.canViewLibrary) {
    throw new ApiError(403, 'PRIVATE_PROFILE', 'This profile is private');
  }

  const snapshot = await getCloudLibraryForUser(c.env.DB, targetUser.id, undefined, {
    coversBaseUrl: c.env.COVERS_BASE_URL,
  });
  const library = snapshot.exists && !snapshot.unchanged ? snapshot.library : null;
  const readingStats = library ? getReadingStats(library) : EMPTY_READING_STATS;

  const payload: RemoteUserLibrary = {
    owner: profile,
    library,
    readingStats,
  };

  return c.json({ data: payload }, 200);
});

usersRoutes.get('/:handle/posts', async (c) => {
  const viewerId = c.get('authUser')?.id ?? null;
  const targetUser = await resolveOnboardedUser(c.env.DB, c.req.param('handle'));

  const followStatus =
    viewerId !== null && viewerId !== targetUser.id
      ? await getFollowStatus(c.env.DB, viewerId, targetUser.id)
      : 'none';

  const canView = canViewUserContent({
    viewerId,
    targetUserId: targetUser.id,
    targetVisibility: targetUser.visibility,
    followStatus,
  });

  if (!canView) {
    throw new ApiError(403, 'PRIVATE_PROFILE', 'This profile is private');
  }

  const cursorRaw = c.req.query('cursor');
  const limitRaw = c.req.query('limit');

  let cursor = null;
  if (cursorRaw !== undefined && cursorRaw.length > 0) {
    cursor = decodeFeedCursor(cursorRaw);
    if (!cursor) {
      throw new ApiError(400, 'INVALID_CURSOR', 'Invalid feed cursor');
    }
  }

  let limit = 20;
  if (limitRaw !== undefined) {
    if (!/^\d+$/.test(limitRaw) || Number(limitRaw) < 1) {
      throw new ApiError(400, 'INVALID_LIMIT', 'limit must be a positive integer');
    }
    limit = Math.min(50, Number(limitRaw));
  }

  const page = await listUserPosts(c.env.DB, {
    targetUserId: targetUser.id,
    viewerId,
    followStatus,
    cursor,
    limit,
    coversBaseUrl: c.env.COVERS_BASE_URL,
  });

  return c.json({ data: page }, 200);
});

usersRoutes.post('/:handle/follow', requireAuth, async (c) => {
  const viewer = c.get('authUser')!;
  const targetUser = await resolveOnboardedUser(c.env.DB, c.req.param('handle'));

  if (targetUser.id === viewer.id) {
    throw new ApiError(400, 'CANNOT_FOLLOW_SELF', 'You cannot follow yourself');
  }

  const result = await followUser(c.env.DB, {
    followerId: viewer.id,
    targetUser,
  });

  return c.json({ data: result }, 200);
});

usersRoutes.delete('/:handle/follow', requireAuth, async (c) => {
  const viewer = c.get('authUser')!;
  const targetUser = await resolveOnboardedUser(c.env.DB, c.req.param('handle'));

  await unfollowUser(c.env.DB, {
    followerId: viewer.id,
    followeeId: targetUser.id,
  });

  const result: FollowActionResult = {
    handle: targetUser.handle!,
    relationship: 'none',
  };

  return c.json({ data: result }, 200);
});
