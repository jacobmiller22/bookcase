import type {
  DiscoverUserSummary,
  FollowActionResult,
  FollowRelationship,
  FollowRequestItem,
  OutgoingFollowRequestItem,
  UserSummary,
} from '../../src/domain/social';
import type { FollowStatus, UserRow } from './types';

export interface SearchOnboardedUsersInput {
  readonly query?: string;
  readonly viewerId: string | null;
  readonly limit?: number;
}

export interface FollowCounts {
  readonly followerCount: number;
  readonly followingCount: number;
}

export interface FollowUserInput {
  readonly followerId: string;
  readonly targetUser: UserRow;
  readonly now?: string;
}

export interface UnfollowUserInput {
  readonly followerId: string;
  readonly followeeId: string;
}

export interface FollowRequestActionInput {
  readonly followeeId: string;
  readonly followerId: string;
  readonly now?: string;
}

export interface RemoveFollowerInput {
  readonly followeeId: string;
  readonly followerId: string;
}

type UserWithRelationshipRow = UserRow & {
  readonly follow_status: FollowStatus | null;
  readonly follows_viewer: number;
};

type DiscoverUserRow = UserWithRelationshipRow & {
  readonly book_count: number | null;
  readonly common_book_count: number | null;
  readonly currently_reading_title: string | null;
};

type FollowRequestJoinedRow = UserWithRelationshipRow & {
  readonly request_created_at: string;
};

function escapeLikePattern(raw: string): string {
  return raw.replace(/[\\%_]/g, '\\$&');
}

function mapFollowStatusToRelationship(
  viewerId: string | null,
  targetUserId: string,
  followStatus: FollowStatus | null,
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

function toUserSummary(row: UserWithRelationshipRow, viewerId: string | null): UserSummary {
  return {
    id: row.id,
    handle: row.handle ?? '',
    displayName: row.display_name,
    avatarUrl: row.avatar_url,
    bio: row.bio,
    visibility: row.visibility,
    relationship: mapFollowStatusToRelationship(viewerId, row.id, row.follow_status),
    followsViewer: Boolean(row.follows_viewer),
  };
}

function toDiscoverUserSummary(
  row: DiscoverUserRow,
  viewerId: string | null,
): DiscoverUserSummary {
  return {
    ...toUserSummary(row, viewerId),
    bookCount: row.book_count !== null ? Number(row.book_count) : null,
    commonBookCount:
      row.common_book_count !== null ? Number(row.common_book_count) : null,
    currentlyReadingTitle: row.currently_reading_title ?? null,
  };
}

export async function searchOnboardedUsers(
  db: D1Database,
  input: SearchOnboardedUsersInput,
): Promise<DiscoverUserSummary[]> {
  const limit = Math.max(1, Math.min(50, input.limit ?? 20));
  const trimmed = (input.query ?? '').trim().replace(/^@+/, '').toLowerCase();

  if (trimmed.length === 0) {
    const result = await db
      .prepare(
        `WITH viewer_books AS (
           SELECT lb.isbn13, LOWER(TRIM(lb.title)) AS norm_title
           FROM library_books lb
           INNER JOIN libraries l ON l.id = lb.library_id
           WHERE ? IS NOT NULL
             AND l.owner_id = ?
             AND lb.deleted_at IS NULL
         ),
         candidates AS (
           SELECT
             u.id,
             u.handle,
             u.display_name,
             u.avatar_url,
             u.bio,
             u.visibility,
             u.onboarded_at,
             u.created_at,
             u.updated_at,
             f.status AS follow_status,
             CASE
               WHEN ? IS NOT NULL AND EXISTS (
                 SELECT 1 FROM follows fv
                 WHERE fv.follower_id = u.id AND fv.followee_id = ? AND fv.status = 'accepted'
               ) THEN 1 ELSE 0
             END AS follows_viewer,
             CASE
               WHEN u.visibility = 'public' OR f.status = 'accepted' THEN (
                 SELECT COUNT(*)
                 FROM library_books tb
                 INNER JOIN libraries tl ON tl.id = tb.library_id
                 WHERE tl.owner_id = u.id AND tb.deleted_at IS NULL
               )
               ELSE NULL
             END AS book_count,
             CASE
               WHEN u.visibility = 'public' OR f.status = 'accepted' THEN (
                 CASE
                   WHEN ? IS NULL THEN 0
                   ELSE (
                     SELECT COUNT(DISTINCT COALESCE(NULLIF(LOWER(TRIM(tb.title)), ''), tb.isbn13))
                     FROM library_books tb
                     INNER JOIN libraries tl ON tl.id = tb.library_id
                     WHERE tl.owner_id = u.id
                       AND tb.deleted_at IS NULL
                       AND EXISTS (
                         SELECT 1 FROM viewer_books vb
                         WHERE (tb.isbn13 IS NOT NULL AND vb.isbn13 = tb.isbn13)
                            OR (TRIM(tb.title) != '' AND vb.norm_title = LOWER(TRIM(tb.title)))
                       )
                   )
                 END
               )
               ELSE NULL
             END AS common_book_count,
             CASE
               WHEN u.visibility = 'public' OR f.status = 'accepted' THEN (
                 SELECT lb.title
                 FROM library_books lb
                 INNER JOIN libraries l ON l.id = lb.library_id
                 WHERE l.owner_id = u.id
                   AND lb.deleted_at IS NULL
                   AND lb.reading_status = 'reading'
                 ORDER BY COALESCE(lb.reading_updated_at, lb.reading_started_at, lb.updated_at, lb.added_at) DESC, lb.id ASC
                 LIMIT 1
               )
               ELSE NULL
             END AS currently_reading_title
           FROM users u
           LEFT JOIN follows f
             ON f.followee_id = u.id AND f.follower_id = ?
           WHERE u.handle IS NOT NULL
             AND u.onboarded_at IS NOT NULL
             AND (? IS NULL OR u.id != ?)
         )
         SELECT *
         FROM candidates
         ORDER BY
           COALESCE(common_book_count, 0) DESC,
           CASE WHEN COALESCE(book_count, 0) > 0 THEN 0 ELSE 1 END ASC,
           created_at DESC,
           handle ASC
         LIMIT ?`,
      )
      .bind(
        input.viewerId,
        input.viewerId,
        input.viewerId,
        input.viewerId,
        input.viewerId,
        input.viewerId,
        input.viewerId,
        input.viewerId,
        limit,
      )
      .all<DiscoverUserRow>();

    return (result.results ?? []).map((row) => toDiscoverUserSummary(row, input.viewerId));
  }

  const pattern = `%${escapeLikePattern(trimmed)}%`;
  const result = await db
    .prepare(
      `WITH viewer_books AS (
         SELECT lb.isbn13, LOWER(TRIM(lb.title)) AS norm_title
         FROM library_books lb
         INNER JOIN libraries l ON l.id = lb.library_id
         WHERE ? IS NOT NULL
           AND l.owner_id = ?
           AND lb.deleted_at IS NULL
       ),
       candidates AS (
         SELECT
           u.id,
           u.handle,
           u.display_name,
           u.avatar_url,
           u.bio,
           u.visibility,
           u.onboarded_at,
           u.created_at,
           u.updated_at,
           f.status AS follow_status,
           CASE
             WHEN ? IS NOT NULL AND EXISTS (
               SELECT 1 FROM follows fv
               WHERE fv.follower_id = u.id AND fv.followee_id = ? AND fv.status = 'accepted'
             ) THEN 1 ELSE 0
           END AS follows_viewer,
           CASE
             WHEN u.visibility = 'public' OR f.status = 'accepted' THEN (
               SELECT COUNT(*)
               FROM library_books tb
               INNER JOIN libraries tl ON tl.id = tb.library_id
               WHERE tl.owner_id = u.id AND tb.deleted_at IS NULL
             )
             ELSE NULL
           END AS book_count,
           CASE
             WHEN u.visibility = 'public' OR f.status = 'accepted' THEN (
               CASE
                 WHEN ? IS NULL THEN 0
                 ELSE (
                   SELECT COUNT(DISTINCT COALESCE(NULLIF(LOWER(TRIM(tb.title)), ''), tb.isbn13))
                   FROM library_books tb
                   INNER JOIN libraries tl ON tl.id = tb.library_id
                   WHERE tl.owner_id = u.id
                     AND tb.deleted_at IS NULL
                     AND EXISTS (
                       SELECT 1 FROM viewer_books vb
                       WHERE (tb.isbn13 IS NOT NULL AND vb.isbn13 = tb.isbn13)
                          OR (TRIM(tb.title) != '' AND vb.norm_title = LOWER(TRIM(tb.title)))
                     )
                 )
               END
             )
             ELSE NULL
           END AS common_book_count,
           CASE
             WHEN u.visibility = 'public' OR f.status = 'accepted' THEN (
               SELECT lb.title
               FROM library_books lb
               INNER JOIN libraries l ON l.id = lb.library_id
               WHERE l.owner_id = u.id
                 AND lb.deleted_at IS NULL
                 AND lb.reading_status = 'reading'
               ORDER BY COALESCE(lb.reading_updated_at, lb.reading_started_at, lb.updated_at, lb.added_at) DESC, lb.id ASC
               LIMIT 1
             )
             ELSE NULL
           END AS currently_reading_title
         FROM users u
         LEFT JOIN follows f
           ON f.followee_id = u.id AND f.follower_id = ?
         WHERE u.handle IS NOT NULL
           AND u.onboarded_at IS NOT NULL
           AND (? IS NULL OR u.id != ?)
           AND (
             LOWER(u.handle) LIKE ? ESCAPE '\\'
             OR LOWER(u.display_name) LIKE ? ESCAPE '\\'
           )
       )
       SELECT *
       FROM candidates
       ORDER BY
         CASE WHEN LOWER(handle) = ? THEN 0 WHEN LOWER(handle) LIKE ? ESCAPE '\\' THEN 1 ELSE 2 END,
         handle ASC
       LIMIT ?`,
    )
    .bind(
      input.viewerId,
      input.viewerId,
      input.viewerId,
      input.viewerId,
      input.viewerId,
      input.viewerId,
      input.viewerId,
      input.viewerId,
      pattern,
      pattern,
      trimmed,
      `${escapeLikePattern(trimmed)}%`,
      limit,
    )
    .all<DiscoverUserRow>();

  return (result.results ?? []).map((row) => toDiscoverUserSummary(row, input.viewerId));
}

export async function getFollowStatus(
  db: D1Database,
  followerId: string | null,
  followeeId: string,
): Promise<FollowStatus | 'none'> {
  if (followerId === null || followerId === followeeId) {
    return 'none';
  }
  const row = await db
    .prepare('SELECT status FROM follows WHERE follower_id = ? AND followee_id = ? LIMIT 1')
    .bind(followerId, followeeId)
    .first<{ status: FollowStatus }>();
  return row?.status ?? 'none';
}

export async function getFollowCounts(
  db: D1Database,
  userId: string,
): Promise<FollowCounts> {
  const [followersRow, followingRow] = await Promise.all([
    db
      .prepare(
        `SELECT COUNT(*) AS count FROM follows
         WHERE followee_id = ? AND status = 'accepted'`,
      )
      .bind(userId)
      .first<{ count: number }>(),
    db
      .prepare(
        `SELECT COUNT(*) AS count FROM follows
         WHERE follower_id = ? AND status = 'accepted'`,
      )
      .bind(userId)
      .first<{ count: number }>(),
  ]);

  return {
    followerCount: Number(followersRow?.count ?? 0),
    followingCount: Number(followingRow?.count ?? 0),
  };
}

export async function followUser(
  db: D1Database,
  input: FollowUserInput,
): Promise<FollowActionResult> {
  const handle = input.targetUser.handle ?? '';
  if (input.followerId === input.targetUser.id) {
    return { handle, relationship: 'self' };
  }

  const existing = await getFollowStatus(db, input.followerId, input.targetUser.id);
  if (existing === 'accepted') {
    return { handle, relationship: 'following' };
  }

  const now = input.now ?? new Date().toISOString();
  const nextStatus: FollowStatus =
    input.targetUser.visibility === 'public' ? 'accepted' : 'pending';
  const respondedAt = nextStatus === 'accepted' ? now : null;

  await db
    .prepare(
      `INSERT INTO follows (follower_id, followee_id, status, created_at, responded_at)
       VALUES (?, ?, ?, ?, ?)
       ON CONFLICT (follower_id, followee_id) DO UPDATE SET
         status = CASE
           WHEN follows.status = 'accepted' THEN 'accepted'
           ELSE excluded.status
         END,
         responded_at = CASE
           WHEN follows.status = 'accepted' THEN follows.responded_at
           ELSE excluded.responded_at
         END`,
    )
    .bind(input.followerId, input.targetUser.id, nextStatus, now, respondedAt)
    .run();

  return {
    handle,
    relationship: nextStatus === 'accepted' ? 'following' : 'pending',
  };
}

export async function unfollowUser(
  db: D1Database,
  input: UnfollowUserInput,
): Promise<{ readonly removed: boolean; readonly relationship: 'none' }> {
  const result = await db
    .prepare('DELETE FROM follows WHERE follower_id = ? AND followee_id = ?')
    .bind(input.followerId, input.followeeId)
    .run();

  return {
    removed: (result.meta?.changes ?? 0) > 0,
    relationship: 'none',
  };
}

export async function listIncomingFollowRequests(
  db: D1Database,
  userId: string,
): Promise<FollowRequestItem[]> {
  const result = await db
    .prepare(
      `SELECT u.*, rev.status AS follow_status, 0 AS follows_viewer, req.created_at AS request_created_at
       FROM follows req
       INNER JOIN users u ON u.id = req.follower_id
       LEFT JOIN follows rev
         ON rev.follower_id = ? AND rev.followee_id = u.id
       WHERE req.followee_id = ? AND req.status = 'pending'
       ORDER BY req.created_at DESC, u.handle ASC`,
    )
    .bind(userId, userId)
    .all<FollowRequestJoinedRow>();

  return (result.results ?? []).map((row) => ({
    follower: toUserSummary(row, userId),
    createdAt: row.request_created_at,
  }));
}

export async function listOutgoingFollowRequests(
  db: D1Database,
  userId: string,
): Promise<OutgoingFollowRequestItem[]> {
  const result = await db
    .prepare(
      `SELECT u.*, req.status AS follow_status,
         CASE
           WHEN EXISTS (
             SELECT 1 FROM follows fv
             WHERE fv.follower_id = u.id AND fv.followee_id = ? AND fv.status = 'accepted'
           ) THEN 1 ELSE 0
         END AS follows_viewer,
         req.created_at AS request_created_at
       FROM follows req
       INNER JOIN users u ON u.id = req.followee_id
       WHERE req.follower_id = ? AND req.status = 'pending' AND u.handle IS NOT NULL
       ORDER BY req.created_at DESC, u.handle ASC`,
    )
    .bind(userId, userId)
    .all<FollowRequestJoinedRow>();

  return (result.results ?? []).map((row) => ({
    followee: toUserSummary(row, userId),
    createdAt: row.request_created_at,
  }));
}

export async function acceptFollowRequest(
  db: D1Database,
  input: FollowRequestActionInput,
): Promise<boolean> {
  const now = input.now ?? new Date().toISOString();
  const result = await db
    .prepare(
      `UPDATE follows
       SET status = 'accepted', responded_at = ?
       WHERE followee_id = ? AND follower_id = ? AND status = 'pending'`,
    )
    .bind(now, input.followeeId, input.followerId)
    .run();

  return (result.meta?.changes ?? 0) > 0;
}

export async function rejectFollowRequest(
  db: D1Database,
  input: Omit<FollowRequestActionInput, 'now'>,
): Promise<boolean> {
  const result = await db
    .prepare(
      `DELETE FROM follows
       WHERE followee_id = ? AND follower_id = ? AND status = 'pending'`,
    )
    .bind(input.followeeId, input.followerId)
    .run();

  return (result.meta?.changes ?? 0) > 0;
}

export async function acceptAllPendingFollowRequests(
  db: D1Database,
  userId: string,
  now: string = new Date().toISOString(),
): Promise<number> {
  const result = await db
    .prepare(
      `UPDATE follows
       SET status = 'accepted', responded_at = ?
       WHERE followee_id = ? AND status = 'pending'`,
    )
    .bind(now, userId)
    .run();

  return result.meta?.changes ?? 0;
}

export async function removeFollower(
  db: D1Database,
  input: RemoveFollowerInput,
): Promise<boolean> {
  const result = await db
    .prepare('DELETE FROM follows WHERE followee_id = ? AND follower_id = ?')
    .bind(input.followeeId, input.followerId)
    .run();

  return (result.meta?.changes ?? 0) > 0;
}

export async function listFollowing(
  db: D1Database,
  viewerId: string,
): Promise<UserSummary[]> {
  const result = await db
    .prepare(
      `SELECT u.*, f.status AS follow_status,
         CASE
           WHEN EXISTS (
             SELECT 1 FROM follows fv
             WHERE fv.follower_id = u.id AND fv.followee_id = ? AND fv.status = 'accepted'
           ) THEN 1 ELSE 0
         END AS follows_viewer
       FROM follows f
       INNER JOIN users u ON u.id = f.followee_id
       WHERE f.follower_id = ? AND f.status = 'accepted' AND u.handle IS NOT NULL
       ORDER BY u.handle ASC`,
    )
    .bind(viewerId, viewerId)
    .all<UserWithRelationshipRow>();

  return (result.results ?? []).map((row) => toUserSummary(row, viewerId));
}

export async function listFollowers(
  db: D1Database,
  viewerId: string,
): Promise<UserSummary[]> {
  const result = await db
    .prepare(
      `SELECT u.*, rev.status AS follow_status, 1 AS follows_viewer
       FROM follows f
       INNER JOIN users u ON u.id = f.follower_id
       LEFT JOIN follows rev
         ON rev.follower_id = ? AND rev.followee_id = u.id
       WHERE f.followee_id = ? AND f.status = 'accepted' AND u.handle IS NOT NULL
       ORDER BY u.handle ASC`,
    )
    .bind(viewerId, viewerId)
    .all<UserWithRelationshipRow>();

  return (result.results ?? []).map((row) => toUserSummary(row, viewerId));
}

export async function getActiveBookCountForUser(
  db: D1Database,
  userId: string,
): Promise<number> {
  const row = await db
    .prepare(
      `SELECT COUNT(*) AS count
       FROM library_books lb
       INNER JOIN libraries l ON l.id = lb.library_id
       WHERE l.owner_id = ? AND lb.deleted_at IS NULL`,
    )
    .bind(userId)
    .first<{ count: number }>();

  return Number(row?.count ?? 0);
}
