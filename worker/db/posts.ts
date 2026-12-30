import {
  computeReadingProgressDeltas,
  type ActivityPost,
  type CreatePostInput,
  type CreatePostResult,
  type FeedPage,
  type PostBookSnapshot,
  type PostPayload,
  type PostVisibility,
} from '../../src/domain/posts';
import type { FollowRelationship } from '../../src/domain/social';
import type { FollowStatus, PostRow, UserVisibility } from './types';
import { getCatalogBooksByIsbns } from './catalog';
import { buildCoverCdnUrl, isLegacyThirdPartyCoverUrl } from '../catalog/covers';

export interface FeedCursor {
  readonly createdAt: string;
  readonly id: string;
}

export interface CreateOrCoalescePostInput {
  readonly authorId: string;
  readonly input: CreatePostInput;
  readonly now?: string;
}

export interface UpdatePostRecordInput {
  readonly postId: string;
  readonly authorId: string;
  readonly note?: string | null;
  readonly visibility?: PostVisibility;
  readonly now?: string;
}

export type PostMutationResult =
  | { readonly ok: true; readonly post: ActivityPost }
  | { readonly ok: false; readonly code: 'POST_NOT_FOUND' | 'FORBIDDEN' };

export type DeletePostResult =
  | { readonly ok: true }
  | { readonly ok: false; readonly code: 'POST_NOT_FOUND' | 'FORBIDDEN' };

export interface ListFeedPostsInput {
  readonly viewerId: string;
  readonly cursor?: FeedCursor | null;
  readonly limit?: number;
  readonly coversBaseUrl?: string;
}

export interface ListUserPostsInput {
  readonly targetUserId: string;
  readonly viewerId: string | null;
  readonly followStatus: FollowStatus | 'none';
  readonly cursor?: FeedCursor | null;
  readonly limit?: number;
  readonly coversBaseUrl?: string;
}

type PostJoinedAuthorRow = PostRow & {
  readonly author_handle: string | null;
  readonly author_display_name: string;
  readonly author_avatar_url: string | null;
  readonly author_bio: string;
  readonly author_visibility: UserVisibility;
  readonly viewer_follows_status: FollowStatus | null;
  readonly author_follows_viewer_status: FollowStatus | null;
};

export function encodeFeedCursor(createdAt: string, id: string): string {
  return `${createdAt}|${id}`;
}

export function decodeFeedCursor(raw: string): FeedCursor | null {
  const parts = raw.split('|');
  if (parts.length !== 2) {
    return null;
  }
  const [createdAt, id] = parts;
  if (!createdAt || !id || createdAt.trim().length === 0 || id.trim().length === 0) {
    return null;
  }
  if (Number.isNaN(Date.parse(createdAt))) {
    return null;
  }
  return { createdAt, id };
}

function mapRelationship(
  viewerId: string | null,
  authorId: string,
  followStatus: FollowStatus | null,
): FollowRelationship {
  if (viewerId !== null && viewerId === authorId) {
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

function mapJoinedRowToActivityPost(
  row: PostJoinedAuthorRow,
  viewerId: string | null,
): ActivityPost {
  const book = JSON.parse(row.book_snapshot_json) as PostBookSnapshot;
  const payload = JSON.parse(row.payload_json) as PostPayload;

  return {
    id: row.id,
    author: {
      id: row.author_id,
      handle: row.author_handle ?? '',
      displayName: row.author_display_name,
      avatarUrl: row.author_avatar_url,
      bio: row.author_bio,
      visibility: row.author_visibility,
      relationship: mapRelationship(viewerId, row.author_id, row.viewer_follows_status),
      followsViewer: row.author_follows_viewer_status === 'accepted',
    },
    type: row.type,
    libraryId: row.library_id,
    libraryBookId: row.library_book_id,
    book,
    payload,
    note: row.note,
    visibility: row.visibility,
    clientSessionKey: row.client_session_key,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

async function fetchJoinedPostById(
  db: D1Database,
  postId: string,
  viewerId: string | null,
): Promise<ActivityPost | null> {
  const row = await db
    .prepare(
      `SELECT p.*,
              u.handle AS author_handle,
              u.display_name AS author_display_name,
              u.avatar_url AS author_avatar_url,
              u.bio AS author_bio,
              u.visibility AS author_visibility,
              vf.status AS viewer_follows_status,
              af.status AS author_follows_viewer_status
       FROM posts p
       INNER JOIN users u ON u.id = p.author_id
       LEFT JOIN follows vf
         ON vf.follower_id = ? AND vf.followee_id = p.author_id
       LEFT JOIN follows af
         ON af.follower_id = p.author_id AND af.followee_id = ?
       WHERE p.id = ? AND p.deleted_at IS NULL
       LIMIT 1`,
    )
    .bind(viewerId, viewerId, postId)
    .first<PostJoinedAuthorRow>();

  return row ? mapJoinedRowToActivityPost(row, viewerId) : null;
}

export async function createOrCoalescePost(
  db: D1Database,
  params: CreateOrCoalescePostInput,
): Promise<CreatePostResult> {
  const now = params.now ?? new Date().toISOString();
  const { input } = params;
  const sessionKey = input.clientSessionKey?.trim() || null;

  if (sessionKey !== null) {
    const existing = await db
      .prepare(
        `SELECT * FROM posts
         WHERE author_id = ? AND client_session_key = ? AND deleted_at IS NULL
         LIMIT 1`,
      )
      .bind(params.authorId, sessionKey)
      .first<PostRow>();

    if (existing) {
      let nextPayload: PostPayload = input.payload;
      if (existing.type === 'reading_progress' && input.payload.type === 'reading_progress') {
        const existingPayload = JSON.parse(existing.payload_json) as PostPayload;
        if (existingPayload.type === 'reading_progress') {
          const { deltaPages, deltaPct } = computeReadingProgressDeltas(
            existingPayload.from,
            input.payload.to,
            input.book.pageCount,
          );
          nextPayload = {
            type: 'reading_progress',
            from: existingPayload.from,
            to: input.payload.to,
            deltaPages,
            deltaPct,
          };
        }
      }

      const nextNote = input.note !== undefined ? input.note : existing.note;
      const nextVisibility = input.visibility ?? existing.visibility;

      await db
        .prepare(
          `UPDATE posts
           SET book_snapshot_json = ?,
               payload_json = ?,
               note = ?,
               visibility = ?,
               updated_at = ?
           WHERE id = ?`,
        )
        .bind(
          JSON.stringify(input.book),
          JSON.stringify(nextPayload),
          nextNote,
          nextVisibility,
          now,
          existing.id,
        )
        .run();

      const updated = await fetchJoinedPostById(db, existing.id, params.authorId);
      if (!updated) {
        throw new Error('Failed to load coalesced post');
      }
      return { post: updated, coalesced: true };
    }
  }

  const postId = crypto.randomUUID();
  const visibility: PostVisibility = input.visibility ?? 'inherit';

  await db
    .prepare(
      `INSERT INTO posts (
         id, author_id, type, library_id, library_book_id,
         book_snapshot_json, payload_json, note, visibility,
         client_session_key, created_at, updated_at, deleted_at
       )
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL)`,
    )
    .bind(
      postId,
      params.authorId,
      input.type,
      input.libraryId ?? null,
      input.libraryBookId ?? null,
      JSON.stringify(input.book),
      JSON.stringify(input.payload),
      input.note ?? null,
      visibility,
      sessionKey,
      now,
      now,
    )
    .run();

  const created = await fetchJoinedPostById(db, postId, params.authorId);
  if (!created) {
    throw new Error('Failed to load created post');
  }
  return { post: created, coalesced: false };
}

export async function updatePost(
  db: D1Database,
  params: UpdatePostRecordInput,
): Promise<PostMutationResult> {
  const existing = await db
    .prepare('SELECT * FROM posts WHERE id = ? AND deleted_at IS NULL LIMIT 1')
    .bind(params.postId)
    .first<PostRow>();

  if (!existing) {
    return { ok: false, code: 'POST_NOT_FOUND' };
  }
  if (existing.author_id !== params.authorId) {
    return { ok: false, code: 'FORBIDDEN' };
  }

  const now = params.now ?? new Date().toISOString();
  const nextNote = params.note !== undefined ? params.note : existing.note;
  const nextVisibility = params.visibility ?? existing.visibility;

  await db
    .prepare('UPDATE posts SET note = ?, visibility = ?, updated_at = ? WHERE id = ?')
    .bind(nextNote, nextVisibility, now, params.postId)
    .run();

  const updated = await fetchJoinedPostById(db, params.postId, params.authorId);
  if (!updated) {
    return { ok: false, code: 'POST_NOT_FOUND' };
  }
  return { ok: true, post: updated };
}

export async function softDeletePost(
  db: D1Database,
  params: { readonly postId: string; readonly authorId: string; readonly now?: string },
): Promise<DeletePostResult> {
  const existing = await db
    .prepare('SELECT id, author_id FROM posts WHERE id = ? AND deleted_at IS NULL LIMIT 1')
    .bind(params.postId)
    .first<{ id: string; author_id: string }>();

  if (!existing) {
    return { ok: false, code: 'POST_NOT_FOUND' };
  }
  if (existing.author_id !== params.authorId) {
    return { ok: false, code: 'FORBIDDEN' };
  }

  const now = params.now ?? new Date().toISOString();
  await db
    .prepare('UPDATE posts SET deleted_at = ?, updated_at = ? WHERE id = ?')
    .bind(now, now, params.postId)
    .run();

  return { ok: true };
}

async function upgradePostCovers(
  db: D1Database,
  posts: ActivityPost[],
  coversBaseUrl: string | undefined,
): Promise<ActivityPost[]> {
  if (!coversBaseUrl || posts.length === 0) {
    return posts;
  }
  const isbnsToCheck = posts
    .filter(
      (p) =>
        p.book.isbn13 &&
        (!p.book.coverUrl || isLegacyThirdPartyCoverUrl(p.book.coverUrl)),
    )
    .map((p) => p.book.isbn13!);

  if (isbnsToCheck.length === 0) {
    return posts;
  }

  const catalogByIsbn = await getCatalogBooksByIsbns(db, isbnsToCheck).catch(() => null);
  if (!catalogByIsbn || catalogByIsbn.size === 0) {
    return posts;
  }

  return posts.map((post) => {
    const isbn13 = post.book.isbn13;
    if (!isbn13 || (post.book.coverUrl && !isLegacyThirdPartyCoverUrl(post.book.coverUrl))) {
      return post;
    }
    const cached = catalogByIsbn.get(isbn13);
    if (!cached?.cover_r2_key) {
      return post;
    }
    return {
      ...post,
      book: {
        ...post.book,
        coverUrl: buildCoverCdnUrl(coversBaseUrl, cached.cover_r2_key),
      },
    };
  });
}

export async function listFeedPosts(
  db: D1Database,
  params: ListFeedPostsInput,
): Promise<FeedPage> {
  const limit = Math.max(1, Math.min(50, params.limit ?? 20));
  const cursor = params.cursor ?? null;

  const cursorSql = cursor
    ? 'AND (p.created_at < ? OR (p.created_at = ? AND p.id < ?))'
    : '';
  const bindings: unknown[] = [
    params.viewerId,
    params.viewerId,
    params.viewerId,
    params.viewerId,
  ];
  if (cursor) {
    bindings.push(cursor.createdAt, cursor.createdAt, cursor.id);
  }
  bindings.push(limit + 1);

  const result = await db
    .prepare(
      `SELECT p.*,
              u.handle AS author_handle,
              u.display_name AS author_display_name,
              u.avatar_url AS author_avatar_url,
              u.bio AS author_bio,
              u.visibility AS author_visibility,
              vf.status AS viewer_follows_status,
              af.status AS author_follows_viewer_status
       FROM posts p
       INNER JOIN users u ON u.id = p.author_id
       LEFT JOIN follows vf
         ON vf.follower_id = ? AND vf.followee_id = p.author_id
       LEFT JOIN follows af
         ON af.follower_id = p.author_id AND af.followee_id = ?
       WHERE p.deleted_at IS NULL
         AND (
           p.author_id = ?
           OR (
             p.visibility IN ('inherit', 'followers')
             AND EXISTS (
               SELECT 1 FROM follows f
               WHERE f.follower_id = ?
                 AND f.followee_id = p.author_id
                 AND f.status = 'accepted'
             )
           )
         )
         ${cursorSql}
       ORDER BY p.created_at DESC, p.id DESC
       LIMIT ?`,
    )
    .bind(...bindings)
    .all<PostJoinedAuthorRow>();

  const rows = result.results ?? [];
  const hasMore = rows.length > limit;
  const pageRows = hasMore ? rows.slice(0, limit) : rows;
  const rawPosts = pageRows.map((row) => mapJoinedRowToActivityPost(row, params.viewerId));
  const posts = await upgradePostCovers(db, rawPosts, params.coversBaseUrl);
  const lastPost = posts[posts.length - 1];

  return {
    posts,
    nextCursor: hasMore && lastPost ? encodeFeedCursor(lastPost.createdAt, lastPost.id) : null,
  };
}

export async function listUserPosts(
  db: D1Database,
  params: ListUserPostsInput,
): Promise<FeedPage> {
  const limit = Math.max(1, Math.min(50, params.limit ?? 20));
  const cursor = params.cursor ?? null;

  const isSelf = params.viewerId !== null && params.viewerId === params.targetUserId;
  const visibilitySql = isSelf
    ? `p.visibility IN ('inherit', 'followers', 'private')`
    : params.followStatus === 'accepted'
      ? `p.visibility IN ('inherit', 'followers')`
      : `p.visibility = 'inherit'`;

  const cursorSql = cursor
    ? 'AND (p.created_at < ? OR (p.created_at = ? AND p.id < ?))'
    : '';

  const bindings: unknown[] = [
    params.viewerId,
    params.viewerId,
    params.targetUserId,
  ];
  if (cursor) {
    bindings.push(cursor.createdAt, cursor.createdAt, cursor.id);
  }
  bindings.push(limit + 1);

  const result = await db
    .prepare(
      `SELECT p.*,
              u.handle AS author_handle,
              u.display_name AS author_display_name,
              u.avatar_url AS author_avatar_url,
              u.bio AS author_bio,
              u.visibility AS author_visibility,
              vf.status AS viewer_follows_status,
              af.status AS author_follows_viewer_status
       FROM posts p
       INNER JOIN users u ON u.id = p.author_id
       LEFT JOIN follows vf
         ON vf.follower_id = ? AND vf.followee_id = p.author_id
       LEFT JOIN follows af
         ON af.follower_id = p.author_id AND af.followee_id = ?
       WHERE p.deleted_at IS NULL
         AND p.author_id = ?
         AND ${visibilitySql}
         ${cursorSql}
       ORDER BY p.created_at DESC, p.id DESC
       LIMIT ?`,
    )
    .bind(...bindings)
    .all<PostJoinedAuthorRow>();

  const rows = result.results ?? [];
  const hasMore = rows.length > limit;
  const pageRows = hasMore ? rows.slice(0, limit) : rows;
  const rawPosts = pageRows.map((row) => mapJoinedRowToActivityPost(row, params.viewerId));
  const posts = await upgradePostCovers(db, rawPosts, params.coversBaseUrl);
  const lastPost = posts[posts.length - 1];

  return {
    posts,
    nextCursor: hasMore && lastPost ? encodeFeedCursor(lastPost.createdAt, lastPost.id) : null,
  };
}
