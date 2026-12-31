import { Hono } from 'hono';
import {
  isPostType,
  isPostVisibility,
  isReactionKind,
  validatePostCommentBody,
  validatePostNote,
  type CreatePostInput,
  type PostBookSnapshot,
  type PostPayload,
  type PostType,
  type PostVisibility,
} from '../../src/domain/posts';
import {
  addPostReaction,
  createOrCoalescePost,
  createPostComment,
  likePostComment,
  listPostComments,
  removePostReaction,
  softDeletePost,
  softDeletePostComment,
  unlikePostComment,
  updatePost,
} from '../db';
import type { AppBindings } from '../env';
import { ApiError, requireAuth } from '../middleware';

export const postsRoutes = new Hono<AppBindings>();

async function parseJsonObject(request: Request): Promise<Record<string, unknown>> {
  try {
    const parsed: unknown = await request.json();
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      throw new ApiError(400, 'INVALID_JSON', 'Request body must be a JSON object');
    }
    return parsed as Record<string, unknown>;
  } catch (err) {
    if (err instanceof ApiError) throw err;
    throw new ApiError(400, 'INVALID_JSON', 'Request body must be valid JSON');
  }
}

function parseBookSnapshot(raw: unknown): PostBookSnapshot {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new ApiError(400, 'INVALID_BOOK_SNAPSHOT', 'book snapshot must be an object');
  }
  const obj = raw as Record<string, unknown>;
  if (typeof obj.title !== 'string' || obj.title.trim().length === 0) {
    throw new ApiError(400, 'INVALID_BOOK_SNAPSHOT', 'book.title must be a non-empty string');
  }
  if (!Array.isArray(obj.authors) || obj.authors.some((a) => typeof a !== 'string')) {
    throw new ApiError(400, 'INVALID_BOOK_SNAPSHOT', 'book.authors must be an array of strings');
  }
  if (obj.coverUrl !== undefined && obj.coverUrl !== null && typeof obj.coverUrl !== 'string') {
    throw new ApiError(400, 'INVALID_BOOK_SNAPSHOT', 'book.coverUrl must be a string or null');
  }
  if (obj.isbn13 !== undefined && obj.isbn13 !== null && typeof obj.isbn13 !== 'string') {
    throw new ApiError(400, 'INVALID_BOOK_SNAPSHOT', 'book.isbn13 must be a string or null');
  }
  if (
    obj.pageCount !== undefined &&
    obj.pageCount !== null &&
    (typeof obj.pageCount !== 'number' || !Number.isFinite(obj.pageCount))
  ) {
    throw new ApiError(400, 'INVALID_BOOK_SNAPSHOT', 'book.pageCount must be a number or null');
  }

  return {
    title: obj.title.trim(),
    authors: obj.authors.map((a) => a.trim()).filter(Boolean),
    coverUrl: obj.coverUrl ?? null,
    isbn13: obj.isbn13 ?? null,
    pageCount: obj.pageCount ?? null,
  };
}

function parsePostPayload(raw: unknown, expectedType: PostType): PostPayload {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new ApiError(400, 'INVALID_POST_PAYLOAD', 'payload must be an object');
  }
  const obj = raw as Record<string, unknown>;
  if (obj.type !== expectedType) {
    throw new ApiError(
      400,
      'INVALID_POST_PAYLOAD',
      `payload.type must match post type "${expectedType}"`,
    );
  }
  if (expectedType === 'reading_progress') {
    const to = obj.to;
    if (!to || typeof to !== 'object' || Array.isArray(to)) {
      throw new ApiError(
        400,
        'INVALID_POST_PAYLOAD',
        'reading_progress payload requires a valid "to" progress object',
      );
    }
  }
  return raw as PostPayload;
}

postsRoutes.post('/', requireAuth, async (c) => {
  const currentUser = c.get('authUser')!;
  const body = await parseJsonObject(c.req.raw);

  if (!isPostType(body.type)) {
    throw new ApiError(400, 'INVALID_POST_TYPE', 'Invalid activity post type');
  }

  const book = parseBookSnapshot(body.book);
  const payload = parsePostPayload(body.payload, body.type);

  if (body.note !== undefined && body.note !== null && typeof body.note !== 'string') {
    throw new ApiError(400, 'INVALID_POST_NOTE', 'note must be a string or null');
  }
  const noteCheck = validatePostNote(body.note);
  if (!noteCheck.ok) {
    throw new ApiError(400, 'INVALID_POST_NOTE', noteCheck.error);
  }

  let visibility: PostVisibility = 'inherit';
  if (body.visibility !== undefined) {
    if (!isPostVisibility(body.visibility)) {
      throw new ApiError(400, 'INVALID_POST_VISIBILITY', 'Invalid post visibility');
    }
    visibility = body.visibility;
  }

  if (
    body.libraryId !== undefined &&
    body.libraryId !== null &&
    typeof body.libraryId !== 'string'
  ) {
    throw new ApiError(400, 'INVALID_INPUT', 'libraryId must be a string or null');
  }
  if (
    body.libraryBookId !== undefined &&
    body.libraryBookId !== null &&
    typeof body.libraryBookId !== 'string'
  ) {
    throw new ApiError(400, 'INVALID_INPUT', 'libraryBookId must be a string or null');
  }

  let clientSessionKey: string | null = null;
  if (body.clientSessionKey !== undefined && body.clientSessionKey !== null) {
    if (typeof body.clientSessionKey !== 'string' || body.clientSessionKey.length > 120) {
      throw new ApiError(
        400,
        'INVALID_CLIENT_SESSION_KEY',
        'clientSessionKey must be a string of at most 120 characters',
      );
    }
    clientSessionKey = body.clientSessionKey;
  }

  const input: CreatePostInput = {
    type: body.type,
    libraryId: body.libraryId ?? null,
    libraryBookId: body.libraryBookId ?? null,
    book,
    payload,
    note: noteCheck.value,
    visibility,
    clientSessionKey,
  };

  const result = await createOrCoalescePost(c.env.DB, {
    authorId: currentUser.id,
    input,
  });

  return c.json({ data: result }, result.coalesced ? 200 : 201);
});

postsRoutes.patch('/:id', requireAuth, async (c) => {
  const currentUser = c.get('authUser')!;
  const postId = c.req.param('id');
  const body = await parseJsonObject(c.req.raw);

  let note: string | null | undefined;
  if (body.note !== undefined) {
    if (body.note !== null && typeof body.note !== 'string') {
      throw new ApiError(400, 'INVALID_POST_NOTE', 'note must be a string or null');
    }
    const noteCheck = validatePostNote(body.note);
    if (!noteCheck.ok) {
      throw new ApiError(400, 'INVALID_POST_NOTE', noteCheck.error);
    }
    note = noteCheck.value;
  }

  let visibility: PostVisibility | undefined;
  if (body.visibility !== undefined) {
    if (!isPostVisibility(body.visibility)) {
      throw new ApiError(400, 'INVALID_POST_VISIBILITY', 'Invalid post visibility');
    }
    visibility = body.visibility;
  }

  const result = await updatePost(c.env.DB, {
    postId,
    authorId: currentUser.id,
    note,
    visibility,
  });

  if (!result.ok) {
    if (result.code === 'FORBIDDEN') {
      throw new ApiError(403, 'FORBIDDEN', 'You cannot edit this post');
    }
    throw new ApiError(404, 'POST_NOT_FOUND', 'Post not found');
  }

  return c.json({ data: { post: result.post } }, 200);
});

postsRoutes.delete('/:id', requireAuth, async (c) => {
  const currentUser = c.get('authUser')!;
  const postId = c.req.param('id');

  const result = await softDeletePost(c.env.DB, {
    postId,
    authorId: currentUser.id,
  });

  if (!result.ok) {
    if (result.code === 'FORBIDDEN') {
      throw new ApiError(403, 'FORBIDDEN', 'You cannot delete this post');
    }
    throw new ApiError(404, 'POST_NOT_FOUND', 'Post not found');
  }

  return c.json({ data: { deleted: true } }, 200);
});

postsRoutes.post('/:id/reactions', requireAuth, async (c) => {
  const currentUser = c.get('authUser')!;
  const postId = c.req.param('id');
  const body = await parseJsonObject(c.req.raw);

  if (!isReactionKind(body.reaction)) {
    throw new ApiError(400, 'INVALID_REACTION', 'Invalid reaction kind');
  }

  const result = await addPostReaction(c.env.DB, {
    postId,
    userId: currentUser.id,
    reaction: body.reaction,
  });

  if (!result.ok) {
    if (result.code === 'FORBIDDEN') {
      throw new ApiError(403, 'FORBIDDEN', 'You cannot react to this post');
    }
    throw new ApiError(404, 'POST_NOT_FOUND', 'Post not found');
  }

  return c.json({ data: { postId, reactions: result.reactions } }, 200);
});

postsRoutes.delete('/:id/reactions/:reaction', requireAuth, async (c) => {
  const currentUser = c.get('authUser')!;
  const postId = c.req.param('id');
  const reactionParam = c.req.param('reaction');

  if (!isReactionKind(reactionParam)) {
    throw new ApiError(400, 'INVALID_REACTION', 'Invalid reaction kind');
  }

  const result = await removePostReaction(c.env.DB, {
    postId,
    userId: currentUser.id,
    reaction: reactionParam,
  });

  if (!result.ok) {
    if (result.code === 'FORBIDDEN') {
      throw new ApiError(403, 'FORBIDDEN', 'You cannot react to this post');
    }
    throw new ApiError(404, 'POST_NOT_FOUND', 'Post not found');
  }

  return c.json({ data: { postId, reactions: result.reactions } }, 200);
});

postsRoutes.get('/:id/comments', async (c) => {
  const postId = c.req.param('id');
  const viewerId = c.get('authUser')?.id ?? null;

  const result = await listPostComments(c.env.DB, { postId, viewerId });
  if (!result.ok) {
    if (result.code === 'FORBIDDEN') {
      throw new ApiError(403, 'FORBIDDEN', 'You cannot view comments on this post');
    }
    throw new ApiError(404, 'POST_NOT_FOUND', 'Post not found');
  }

  return c.json({ data: { comments: result.comments } }, 200);
});

postsRoutes.post('/:id/comments', requireAuth, async (c) => {
  const currentUser = c.get('authUser')!;
  const postId = c.req.param('id');
  const body = await parseJsonObject(c.req.raw);

  if (typeof body.body !== 'string') {
    throw new ApiError(400, 'INVALID_COMMENT_BODY', 'body must be a string');
  }
  const bodyCheck = validatePostCommentBody(body.body);
  if (!bodyCheck.ok) {
    throw new ApiError(400, 'INVALID_COMMENT_BODY', bodyCheck.error);
  }

  if (
    body.parentCommentId !== undefined &&
    body.parentCommentId !== null &&
    typeof body.parentCommentId !== 'string'
  ) {
    throw new ApiError(
      400,
      'INVALID_INPUT',
      'parentCommentId must be a string or null',
    );
  }

  const result = await createPostComment(c.env.DB, {
    postId,
    authorId: currentUser.id,
    body: bodyCheck.value,
    parentCommentId: body.parentCommentId ?? null,
  });

  if (!result.ok) {
    if (result.code === 'FORBIDDEN') {
      throw new ApiError(403, 'FORBIDDEN', 'You cannot comment on this post');
    }
    if (result.code === 'COMMENT_NOT_FOUND') {
      throw new ApiError(404, 'COMMENT_NOT_FOUND', 'Parent comment not found');
    }
    throw new ApiError(404, 'POST_NOT_FOUND', 'Post not found');
  }

  return c.json(
    { data: { comment: result.comment, commentCount: result.commentCount } },
    201,
  );
});

postsRoutes.delete('/:id/comments/:commentId', requireAuth, async (c) => {
  const currentUser = c.get('authUser')!;
  const postId = c.req.param('id');
  const commentId = c.req.param('commentId');

  const result = await softDeletePostComment(c.env.DB, {
    postId,
    commentId,
    actorId: currentUser.id,
  });

  if (!result.ok) {
    if (result.code === 'FORBIDDEN') {
      throw new ApiError(403, 'FORBIDDEN', 'You cannot delete this comment');
    }
    throw new ApiError(404, 'COMMENT_NOT_FOUND', 'Comment not found');
  }

  return c.json(
    {
      data: {
        deleted: true,
        commentCount: result.commentCount,
        topComment: result.topComment,
      },
    },
    200,
  );
});

postsRoutes.post('/:id/comments/:commentId/likes', requireAuth, async (c) => {
  const currentUser = c.get('authUser')!;
  const postId = c.req.param('id');
  const commentId = c.req.param('commentId');

  const result = await likePostComment(c.env.DB, {
    postId,
    commentId,
    userId: currentUser.id,
  });

  if (!result.ok) {
    if (result.code === 'FORBIDDEN') {
      throw new ApiError(403, 'FORBIDDEN', 'You cannot like this comment');
    }
    if (result.code === 'COMMENT_NOT_FOUND') {
      throw new ApiError(404, 'COMMENT_NOT_FOUND', 'Comment not found');
    }
    throw new ApiError(404, 'POST_NOT_FOUND', 'Post not found');
  }

  return c.json(
    {
      data: {
        commentId: result.commentId,
        likeCount: result.likeCount,
        viewerLiked: result.viewerLiked,
        topComment: result.topComment,
      },
    },
    200,
  );
});

postsRoutes.delete('/:id/comments/:commentId/likes', requireAuth, async (c) => {
  const currentUser = c.get('authUser')!;
  const postId = c.req.param('id');
  const commentId = c.req.param('commentId');

  const result = await unlikePostComment(c.env.DB, {
    postId,
    commentId,
    userId: currentUser.id,
  });

  if (!result.ok) {
    if (result.code === 'FORBIDDEN') {
      throw new ApiError(403, 'FORBIDDEN', 'You cannot unlike this comment');
    }
    if (result.code === 'COMMENT_NOT_FOUND') {
      throw new ApiError(404, 'COMMENT_NOT_FOUND', 'Comment not found');
    }
    throw new ApiError(404, 'POST_NOT_FOUND', 'Post not found');
  }

  return c.json(
    {
      data: {
        commentId: result.commentId,
        likeCount: result.likeCount,
        viewerLiked: result.viewerLiked,
        topComment: result.topComment,
      },
    },
    200,
  );
});
