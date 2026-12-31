import {
  computeReadingProgressDeltas,
  REACTION_KINDS,
  type ActivityPost,
  type CreatePostInput,
  type CreatePostResult,
  type FeedPage,
  type PostBookSnapshot,
  type PostComment,
  type PostPayload,
  type PostReactionSummary,
  type PostVisibility,
  type ReactionKind,
} from '../../src/domain/posts';
import type { FollowRelationship } from '../../src/domain/social';
import type { FollowStatus, PostCommentRow, PostRow, UserVisibility } from './types';
import { getCatalogBooksByIsbns } from './catalog';
import { getFollowStatus } from './follows';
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
    reactions: [],
    commentCount: 0,
    topComment: null,
  };
}

function sortReactionSummaries(
  summaries: readonly PostReactionSummary[],
): PostReactionSummary[] {
  return [...summaries].sort((a, b) => {
    if (b.count !== a.count) return b.count - a.count;
    return REACTION_KINDS.indexOf(a.reaction) - REACTION_KINDS.indexOf(b.reaction);
  });
}

async function hydratePostEngagement(
  db: D1Database,
  posts: ActivityPost[],
  viewerId: string | null,
): Promise<ActivityPost[]> {
  if (posts.length === 0) {
    return posts;
  }

  const postIds = posts.map((p) => p.id);
  const placeholders = postIds.map(() => '?').join(', ');

  const [reactionsResult, commentsResult, topCommentsResult] = await Promise.all([
    db
      .prepare(
        `SELECT post_id,
                reaction,
                COUNT(*) AS count,
                MAX(CASE WHEN user_id = ? THEN 1 ELSE 0 END) AS viewer_reacted
         FROM post_reactions
         WHERE post_id IN (${placeholders})
         GROUP BY post_id, reaction`,
      )
      .bind(viewerId ?? '', ...postIds)
      .all<{
        post_id: string;
        reaction: ReactionKind;
        count: number;
        viewer_reacted: number;
      }>(),
    db
      .prepare(
        `SELECT post_id, COUNT(*) AS comment_count
         FROM post_comments
         WHERE deleted_at IS NULL AND post_id IN (${placeholders})
         GROUP BY post_id`,
      )
      .bind(...postIds)
      .all<{ post_id: string; comment_count: number }>(),
    db
      .prepare(
        `SELECT c.*,
                u.handle AS author_handle,
                u.display_name AS author_display_name,
                u.avatar_url AS author_avatar_url,
                COUNT(l.user_id) AS like_count,
                MAX(CASE WHEN l.user_id = ? THEN 1 ELSE 0 END) AS viewer_liked
         FROM post_comments c
         INNER JOIN users u ON u.id = c.author_id
         INNER JOIN post_comment_likes l ON l.comment_id = c.id
         WHERE c.deleted_at IS NULL
           AND c.post_id IN (${placeholders})
         GROUP BY c.id
         ORDER BY c.post_id ASC,
                  like_count DESC,
                  CASE WHEN c.parent_comment_id IS NULL THEN 0 ELSE 1 END ASC,
                  c.created_at ASC,
                  c.id ASC`,
      )
      .bind(viewerId ?? '', ...postIds)
      .all<PostCommentJoinedAuthorRow>(),
  ]);

  const reactionsByPost = new Map<string, PostReactionSummary[]>();
  for (const row of reactionsResult.results ?? []) {
    const list = reactionsByPost.get(row.post_id) ?? [];
    list.push({
      reaction: row.reaction,
      count: Number(row.count),
      viewerReacted: Number(row.viewer_reacted) === 1,
    });
    reactionsByPost.set(row.post_id, list);
  }

  const commentCountsByPost = new Map<string, number>();
  for (const row of commentsResult.results ?? []) {
    commentCountsByPost.set(row.post_id, Number(row.comment_count));
  }

  const topCommentByPost = new Map<string, PostComment>();
  for (const row of topCommentsResult.results ?? []) {
    if (!topCommentByPost.has(row.post_id)) {
      topCommentByPost.set(row.post_id, mapCommentRow(row));
    }
  }

  return posts.map((post) => ({
    ...post,
    reactions: sortReactionSummaries(reactionsByPost.get(post.id) ?? []),
    commentCount: commentCountsByPost.get(post.id) ?? 0,
    topComment: topCommentByPost.get(post.id) ?? null,
  }));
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

  if (!row) return null;
  const post = mapJoinedRowToActivityPost(row, viewerId);
  const [hydrated] = await hydratePostEngagement(db, [post], viewerId);
  return hydrated ?? post;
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
  const upgraded = await upgradePostCovers(db, rawPosts, params.coversBaseUrl);
  const posts = await hydratePostEngagement(db, upgraded, params.viewerId);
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
  const upgraded = await upgradePostCovers(db, rawPosts, params.coversBaseUrl);
  const posts = await hydratePostEngagement(db, upgraded, params.viewerId);
  const lastPost = posts[posts.length - 1];

  return {
    posts,
    nextCursor: hasMore && lastPost ? encodeFeedCursor(lastPost.createdAt, lastPost.id) : null,
  };
}

type CanViewPostResult =
  | { readonly ok: true; readonly postAuthorId: string }
  | { readonly ok: false; readonly code: 'POST_NOT_FOUND' | 'FORBIDDEN' };

async function assertCanViewPost(
  db: D1Database,
  postId: string,
  viewerId: string | null,
): Promise<CanViewPostResult> {
  const row = await db
    .prepare(
      `SELECT p.id, p.author_id, p.visibility, u.visibility AS author_visibility
       FROM posts p
       INNER JOIN users u ON u.id = p.author_id
       WHERE p.id = ? AND p.deleted_at IS NULL
       LIMIT 1`,
    )
    .bind(postId)
    .first<{
      id: string;
      author_id: string;
      visibility: PostVisibility;
      author_visibility: UserVisibility;
    }>();

  if (!row) {
    return { ok: false, code: 'POST_NOT_FOUND' };
  }

  if (viewerId !== null && viewerId === row.author_id) {
    return { ok: true, postAuthorId: row.author_id };
  }

  if (row.visibility === 'private') {
    return { ok: false, code: 'FORBIDDEN' };
  }

  const followStatus = viewerId
    ? await getFollowStatus(db, viewerId, row.author_id)
    : 'none';

  if (row.visibility === 'followers') {
    return followStatus === 'accepted'
      ? { ok: true, postAuthorId: row.author_id }
      : { ok: false, code: 'FORBIDDEN' };
  }

  // visibility === 'inherit'
  const allowed =
    row.author_visibility === 'public' || followStatus === 'accepted';
  return allowed
    ? { ok: true, postAuthorId: row.author_id }
    : { ok: false, code: 'FORBIDDEN' };
}

async function getReactionsForPost(
  db: D1Database,
  postId: string,
  viewerId: string | null,
): Promise<PostReactionSummary[]> {
  const result = await db
    .prepare(
      `SELECT reaction,
              COUNT(*) AS count,
              MAX(CASE WHEN user_id = ? THEN 1 ELSE 0 END) AS viewer_reacted
       FROM post_reactions
       WHERE post_id = ?
       GROUP BY reaction`,
    )
    .bind(viewerId ?? '', postId)
    .all<{
      reaction: ReactionKind;
      count: number;
      viewer_reacted: number;
    }>();

  return sortReactionSummaries(
    (result.results ?? []).map((row) => ({
      reaction: row.reaction,
      count: Number(row.count),
      viewerReacted: Number(row.viewer_reacted) === 1,
    })),
  );
}

export type PostReactionMutationResult =
  | { readonly ok: true; readonly reactions: readonly PostReactionSummary[] }
  | { readonly ok: false; readonly code: 'POST_NOT_FOUND' | 'FORBIDDEN' };

export async function addPostReaction(
  db: D1Database,
  params: {
    readonly postId: string;
    readonly userId: string;
    readonly reaction: ReactionKind;
    readonly now?: string;
  },
): Promise<PostReactionMutationResult> {
  const access = await assertCanViewPost(db, params.postId, params.userId);
  if (!access.ok) {
    return access;
  }

  const now = params.now ?? new Date().toISOString();
  await db
    .prepare(
      `INSERT OR IGNORE INTO post_reactions (post_id, user_id, reaction, created_at)
       VALUES (?, ?, ?, ?)`,
    )
    .bind(params.postId, params.userId, params.reaction, now)
    .run();

  const reactions = await getReactionsForPost(db, params.postId, params.userId);
  return { ok: true, reactions };
}

export async function removePostReaction(
  db: D1Database,
  params: {
    readonly postId: string;
    readonly userId: string;
    readonly reaction: ReactionKind;
  },
): Promise<PostReactionMutationResult> {
  const access = await assertCanViewPost(db, params.postId, params.userId);
  if (!access.ok) {
    return access;
  }

  await db
    .prepare(
      `DELETE FROM post_reactions
       WHERE post_id = ? AND user_id = ? AND reaction = ?`,
    )
    .bind(params.postId, params.userId, params.reaction)
    .run();

  const reactions = await getReactionsForPost(db, params.postId, params.userId);
  return { ok: true, reactions };
}

type PostCommentJoinedAuthorRow = PostCommentRow & {
  readonly author_handle: string | null;
  readonly author_display_name: string;
  readonly author_avatar_url: string | null;
  readonly like_count?: number;
  readonly viewer_liked?: number;
};

function mapCommentRow(row: PostCommentJoinedAuthorRow): PostComment {
  return {
    id: row.id,
    postId: row.post_id,
    parentCommentId: row.parent_comment_id,
    author: {
      id: row.author_id,
      handle: row.author_handle ?? '',
      displayName: row.author_display_name,
      avatarUrl: row.author_avatar_url,
    },
    body: row.body,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    likeCount: Number(row.like_count ?? 0),
    viewerLiked: Number(row.viewer_liked ?? 0) === 1,
  };
}

async function getTopLikedCommentForPost(
  db: D1Database,
  postId: string,
  viewerId: string | null,
): Promise<PostComment | null> {
  const row = await db
    .prepare(
      `SELECT c.*,
              u.handle AS author_handle,
              u.display_name AS author_display_name,
              u.avatar_url AS author_avatar_url,
              COUNT(l.user_id) AS like_count,
              MAX(CASE WHEN l.user_id = ? THEN 1 ELSE 0 END) AS viewer_liked
       FROM post_comments c
       INNER JOIN users u ON u.id = c.author_id
       INNER JOIN post_comment_likes l ON l.comment_id = c.id
       WHERE c.deleted_at IS NULL AND c.post_id = ?
       GROUP BY c.id
       ORDER BY like_count DESC,
                CASE WHEN c.parent_comment_id IS NULL THEN 0 ELSE 1 END ASC,
                c.created_at ASC,
                c.id ASC
       LIMIT 1`,
    )
    .bind(viewerId ?? '', postId)
    .first<PostCommentJoinedAuthorRow>();

  return row ? mapCommentRow(row) : null;
}

async function countActiveCommentsForPost(
  db: D1Database,
  postId: string,
): Promise<number> {
  const row = await db
    .prepare(
      `SELECT COUNT(*) AS count
       FROM post_comments
       WHERE post_id = ? AND deleted_at IS NULL`,
    )
    .bind(postId)
    .first<{ count: number }>();
  return Number(row?.count ?? 0);
}

export type ListPostCommentsResult =
  | { readonly ok: true; readonly comments: readonly PostComment[] }
  | { readonly ok: false; readonly code: 'POST_NOT_FOUND' | 'FORBIDDEN' };

export async function listPostComments(
  db: D1Database,
  params: { readonly postId: string; readonly viewerId: string | null },
): Promise<ListPostCommentsResult> {
  const access = await assertCanViewPost(db, params.postId, params.viewerId);
  if (!access.ok) {
    return access;
  }

  const result = await db
    .prepare(
      `SELECT c.*,
              u.handle AS author_handle,
              u.display_name AS author_display_name,
              u.avatar_url AS author_avatar_url,
              COUNT(l.user_id) AS like_count,
              MAX(CASE WHEN l.user_id = ? THEN 1 ELSE 0 END) AS viewer_liked
       FROM post_comments c
       INNER JOIN users u ON u.id = c.author_id
       LEFT JOIN post_comment_likes l ON l.comment_id = c.id
       WHERE c.post_id = ? AND c.deleted_at IS NULL
       GROUP BY c.id
       ORDER BY c.created_at ASC, c.id ASC`,
    )
    .bind(params.viewerId ?? '', params.postId)
    .all<PostCommentJoinedAuthorRow>();

  return {
    ok: true,
    comments: (result.results ?? []).map(mapCommentRow),
  };
}

export type CreatePostCommentResult =
  | {
      readonly ok: true;
      readonly comment: PostComment;
      readonly commentCount: number;
    }
  | {
      readonly ok: false;
      readonly code: 'POST_NOT_FOUND' | 'FORBIDDEN' | 'COMMENT_NOT_FOUND';
    };

export async function createPostComment(
  db: D1Database,
  params: {
    readonly postId: string;
    readonly authorId: string;
    readonly body: string;
    readonly parentCommentId?: string | null;
    readonly now?: string;
  },
): Promise<CreatePostCommentResult> {
  const access = await assertCanViewPost(db, params.postId, params.authorId);
  if (!access.ok) {
    return access;
  }

  let effectiveParentId: string | null = null;
  if (params.parentCommentId) {
    const parent = await db
      .prepare(
        `SELECT id, post_id, parent_comment_id
         FROM post_comments
         WHERE id = ? AND deleted_at IS NULL
         LIMIT 1`,
      )
      .bind(params.parentCommentId)
      .first<{
        id: string;
        post_id: string;
        parent_comment_id: string | null;
      }>();

    if (!parent || parent.post_id !== params.postId) {
      return { ok: false, code: 'COMMENT_NOT_FOUND' };
    }
    effectiveParentId = parent.id;
  }

  const commentId = crypto.randomUUID();
  const now = params.now ?? new Date().toISOString();

  await db
    .prepare(
      `INSERT INTO post_comments (
         id, post_id, author_id, parent_comment_id, body, created_at, updated_at, deleted_at
       )
       VALUES (?, ?, ?, ?, ?, ?, ?, NULL)`,
    )
    .bind(
      commentId,
      params.postId,
      params.authorId,
      effectiveParentId,
      params.body,
      now,
      now,
    )
    .run();

  const [createdRow, commentCount] = await Promise.all([
    db
      .prepare(
        `SELECT c.*,
                u.handle AS author_handle,
                u.display_name AS author_display_name,
                u.avatar_url AS author_avatar_url
         FROM post_comments c
         INNER JOIN users u ON u.id = c.author_id
         WHERE c.id = ?
         LIMIT 1`,
      )
      .bind(commentId)
      .first<PostCommentJoinedAuthorRow>(),
    countActiveCommentsForPost(db, params.postId),
  ]);

  if (!createdRow) {
    throw new Error('Failed to load created comment');
  }

  return {
    ok: true,
    comment: mapCommentRow(createdRow),
    commentCount,
  };
}

export type DeletePostCommentResult =
  | {
      readonly ok: true;
      readonly commentCount: number;
      readonly topComment: PostComment | null;
    }
  | { readonly ok: false; readonly code: 'COMMENT_NOT_FOUND' | 'FORBIDDEN' };

export async function softDeletePostComment(
  db: D1Database,
  params: {
    readonly postId: string;
    readonly commentId: string;
    readonly actorId: string;
    readonly now?: string;
  },
): Promise<DeletePostCommentResult> {
  const row = await db
    .prepare(
      `SELECT c.id, c.post_id, c.author_id, p.author_id AS post_author_id
       FROM post_comments c
       INNER JOIN posts p ON p.id = c.post_id
       WHERE c.id = ? AND c.post_id = ? AND c.deleted_at IS NULL AND p.deleted_at IS NULL
       LIMIT 1`,
    )
    .bind(params.commentId, params.postId)
    .first<{
      id: string;
      post_id: string;
      author_id: string;
      post_author_id: string;
    }>();

  if (!row) {
    return { ok: false, code: 'COMMENT_NOT_FOUND' };
  }

  if (params.actorId !== row.author_id && params.actorId !== row.post_author_id) {
    return { ok: false, code: 'FORBIDDEN' };
  }

  const now = params.now ?? new Date().toISOString();
  await db
    .prepare(
      `UPDATE post_comments
       SET deleted_at = ?, updated_at = ?
       WHERE post_id = ?
         AND deleted_at IS NULL
         AND id IN (
           WITH RECURSIVE descendants(id) AS (
             SELECT id FROM post_comments
             WHERE id = ? AND post_id = ? AND deleted_at IS NULL
             UNION ALL
             SELECT c.id FROM post_comments c
             INNER JOIN descendants d ON c.parent_comment_id = d.id
             WHERE c.post_id = ? AND c.deleted_at IS NULL
           )
           SELECT id FROM descendants
         )`,
    )
    .bind(
      now,
      now,
      params.postId,
      params.commentId,
      params.postId,
      params.postId,
    )
    .run();

  const [commentCount, topComment] = await Promise.all([
    countActiveCommentsForPost(db, params.postId),
    getTopLikedCommentForPost(db, params.postId, params.actorId),
  ]);
  return { ok: true, commentCount, topComment };
}

export type PostCommentLikeMutationResult =
  | {
      readonly ok: true;
      readonly commentId: string;
      readonly likeCount: number;
      readonly viewerLiked: boolean;
      readonly topComment: PostComment | null;
    }
  | {
      readonly ok: false;
      readonly code: 'POST_NOT_FOUND' | 'FORBIDDEN' | 'COMMENT_NOT_FOUND';
    };

export async function likePostComment(
  db: D1Database,
  params: {
    readonly postId: string;
    readonly commentId: string;
    readonly userId: string;
    readonly now?: string;
  },
): Promise<PostCommentLikeMutationResult> {
  const access = await assertCanViewPost(db, params.postId, params.userId);
  if (!access.ok) {
    return access;
  }

  const existing = await db
    .prepare(
      `SELECT id FROM post_comments
       WHERE id = ? AND post_id = ? AND deleted_at IS NULL
       LIMIT 1`,
    )
    .bind(params.commentId, params.postId)
    .first<{ id: string }>();

  if (!existing) {
    return { ok: false, code: 'COMMENT_NOT_FOUND' };
  }

  const now = params.now ?? new Date().toISOString();
  await db
    .prepare(
      `INSERT OR IGNORE INTO post_comment_likes (comment_id, user_id, created_at)
       VALUES (?, ?, ?)`,
    )
    .bind(params.commentId, params.userId, now)
    .run();

  const [countRow, topComment] = await Promise.all([
    db
      .prepare(
        `SELECT COUNT(*) AS count FROM post_comment_likes WHERE comment_id = ?`,
      )
      .bind(params.commentId)
      .first<{ count: number }>(),
    getTopLikedCommentForPost(db, params.postId, params.userId),
  ]);

  return {
    ok: true,
    commentId: params.commentId,
    likeCount: Number(countRow?.count ?? 0),
    viewerLiked: true,
    topComment,
  };
}

export async function unlikePostComment(
  db: D1Database,
  params: {
    readonly postId: string;
    readonly commentId: string;
    readonly userId: string;
  },
): Promise<PostCommentLikeMutationResult> {
  const access = await assertCanViewPost(db, params.postId, params.userId);
  if (!access.ok) {
    return access;
  }

  const existing = await db
    .prepare(
      `SELECT id FROM post_comments
       WHERE id = ? AND post_id = ? AND deleted_at IS NULL
       LIMIT 1`,
    )
    .bind(params.commentId, params.postId)
    .first<{ id: string }>();

  if (!existing) {
    return { ok: false, code: 'COMMENT_NOT_FOUND' };
  }

  await db
    .prepare(
      `DELETE FROM post_comment_likes WHERE comment_id = ? AND user_id = ?`,
    )
    .bind(params.commentId, params.userId)
    .run();

  const [countRow, topComment] = await Promise.all([
    db
      .prepare(
        `SELECT COUNT(*) AS count FROM post_comment_likes WHERE comment_id = ?`,
      )
      .bind(params.commentId)
      .first<{ count: number }>(),
    getTopLikedCommentForPost(db, params.postId, params.userId),
  ]);

  return {
    ok: true,
    commentId: params.commentId,
    likeCount: Number(countRow?.count ?? 0),
    viewerLiked: false,
    topComment,
  };
}
