import { Hono } from 'hono';
import {
  CLUB_VISIBILITIES,
  isValidClubSlug,
  validateClubDescription,
  validateClubName,
  validateClubPostBody,
  validateClubReplyBody,
  validatePacingNote,
  validateTargetFinishDate,
  type ClubBookSnapshot,
  type ClubVisibility,
} from '../../src/domain/bookClubs';
import { isReactionKind } from '../../src/domain/posts';
import {
  acceptClubInvite,
  addClubPostReaction,
  clearClubActiveBook,
  createClub,
  createClubPost,
  createClubPostReply,
  decodeClubCursor,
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
  type ClubCursor,
} from '../db';
import type { AppBindings } from '../env';
import { ApiError, requireAuth, requireOnboarded } from '../middleware';

export const clubsRoutes = new Hono<AppBindings>();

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

async function parseOptionalJsonObject(
  request: Request,
): Promise<Record<string, unknown> | null> {
  const text = await request.text();
  if (text.trim().length === 0) {
    return null;
  }
  try {
    const parsed: unknown = JSON.parse(text);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      throw new ApiError(400, 'INVALID_JSON', 'Request body must be a JSON object');
    }
    return parsed as Record<string, unknown>;
  } catch (err) {
    if (err instanceof ApiError) throw err;
    throw new ApiError(400, 'INVALID_JSON', 'Request body must be valid JSON');
  }
}

function isClubVisibility(value: unknown): value is ClubVisibility {
  return typeof value === 'string' && (CLUB_VISIBILITIES as readonly string[]).includes(value);
}

function parseClubBookSnapshot(raw: unknown): ClubBookSnapshot {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new ApiError(400, 'INVALID_BOOK_SNAPSHOT', 'book must be an object');
  }
  const obj = raw as Record<string, unknown>;
  if (typeof obj.title !== 'string' || obj.title.trim().length === 0) {
    throw new ApiError(400, 'INVALID_BOOK_SNAPSHOT', 'book.title must be a non-empty string');
  }
  if (!Array.isArray(obj.authors) || obj.authors.some((a) => typeof a !== 'string')) {
    throw new ApiError(400, 'INVALID_BOOK_SNAPSHOT', 'book.authors must be an array of strings');
  }
  const optionalStringField = (key: 'workKey' | 'isbn13' | 'coverUrl'): string | null => {
    const val = obj[key];
    if (val === undefined || val === null) return null;
    if (typeof val !== 'string') {
      throw new ApiError(400, 'INVALID_BOOK_SNAPSHOT', `book.${key} must be a string or null`);
    }
    const trimmed = val.trim();
    return trimmed.length > 0 ? trimmed : null;
  };
  const optionalNumberField = (key: 'publishedYear' | 'pageCount'): number | null => {
    const val = obj[key];
    if (val === undefined || val === null) return null;
    if (typeof val !== 'number' || !Number.isFinite(val)) {
      throw new ApiError(400, 'INVALID_BOOK_SNAPSHOT', `book.${key} must be a number or null`);
    }
    return Math.trunc(val);
  };

  return {
    workKey: optionalStringField('workKey'),
    isbn13: optionalStringField('isbn13'),
    title: obj.title.trim(),
    authors: obj.authors.map((a) => a.trim()).filter(Boolean),
    coverUrl: optionalStringField('coverUrl'),
    publishedYear: optionalNumberField('publishedYear'),
    pageCount: optionalNumberField('pageCount'),
  };
}

function parsePaginationQuery(c: { req: { query: (key: string) => string | undefined } }): {
  cursor: ClubCursor | null;
  limit: number | undefined;
} {
  const rawCursor = c.req.query('cursor');
  let cursor: ClubCursor | null = null;
  if (rawCursor !== undefined && rawCursor.length > 0) {
    cursor = decodeClubCursor(rawCursor);
    if (!cursor) {
      throw new ApiError(400, 'INVALID_CURSOR', 'Invalid pagination cursor');
    }
  }

  const rawLimit = c.req.query('limit');
  let limit: number | undefined;
  if (rawLimit !== undefined && rawLimit.length > 0) {
    const parsed = Number(rawLimit);
    if (!Number.isFinite(parsed) || parsed < 1) {
      throw new ApiError(400, 'INVALID_LIMIT', 'limit must be a positive number');
    }
    limit = parsed;
  }

  return { cursor, limit };
}

// ============================================================
// STATIC / LITERAL ROUTES (must precede /:slug)
// ============================================================

clubsRoutes.get('/', async (c) => {
  const viewer = c.get('authUser');
  const query = c.req.query('q') ?? null;
  const { cursor, limit } = parsePaginationQuery(c);

  const hub = await getClubHub(c.env.DB, {
    viewerId: viewer?.id ?? null,
    query,
    cursor,
    limit,
  });

  return c.json({ data: hub }, 200);
});

clubsRoutes.post('/', requireAuth, requireOnboarded, async (c) => {
  const currentUser = c.get('authUser')!;
  const body = await parseJsonObject(c.req.raw);

  if (typeof body.name !== 'string') {
    throw new ApiError(400, 'INVALID_CLUB_NAME', 'Club name is required');
  }
  const nameCheck = validateClubName(body.name);
  if (!nameCheck.ok) {
    throw new ApiError(400, 'INVALID_CLUB_NAME', nameCheck.error);
  }

  if (
    body.description !== undefined &&
    body.description !== null &&
    typeof body.description !== 'string'
  ) {
    throw new ApiError(400, 'INVALID_CLUB_DESCRIPTION', 'Description must be a string');
  }
  const descCheck = validateClubDescription(body.description);
  if (!descCheck.ok) {
    throw new ApiError(400, 'INVALID_CLUB_DESCRIPTION', descCheck.error);
  }

  if (!isClubVisibility(body.visibility)) {
    throw new ApiError(
      400,
      'INVALID_CLUB_VISIBILITY',
      'Visibility must be public or private',
    );
  }

  let customSlug: string | undefined;
  if (body.slug !== undefined) {
    if (typeof body.slug !== 'string') {
      throw new ApiError(400, 'INVALID_CLUB_SLUG', 'Slug must be a string');
    }
    const normalizedSlug = body.slug.trim().toLowerCase();
    if (!isValidClubSlug(normalizedSlug)) {
      throw new ApiError(400, 'INVALID_CLUB_SLUG', 'Invalid club slug');
    }
    customSlug = normalizedSlug;
  }

  const result = await createClub(c.env.DB, {
    ownerId: currentUser.id,
    name: nameCheck.value,
    description: descCheck.value,
    visibility: body.visibility,
    customSlug,
  });

  if (!result.ok) {
    throw new ApiError(409, 'SLUG_TAKEN', 'That club slug is already taken');
  }

  return c.json({ data: { club: result.club } }, 201);
});

clubsRoutes.get('/invites/me', requireAuth, requireOnboarded, async (c) => {
  const currentUser = c.get('authUser')!;
  const invites = await listIncomingClubInvites(c.env.DB, currentUser.id);
  return c.json({ data: { invites } }, 200);
});

clubsRoutes.post('/invites/:inviteId/accept', requireAuth, requireOnboarded, async (c) => {
  const currentUser = c.get('authUser')!;
  const inviteId = c.req.param('inviteId');
  const result = await acceptClubInvite(c.env.DB, {
    inviteId,
    userId: currentUser.id,
  });

  if (!result.ok) {
    throw new ApiError(404, 'INVITE_NOT_FOUND', 'Invite not found');
  }

  return c.json({ data: { club: result.club } }, 200);
});

clubsRoutes.post('/invites/:inviteId/decline', requireAuth, requireOnboarded, async (c) => {
  const currentUser = c.get('authUser')!;
  const inviteId = c.req.param('inviteId');
  const result = await declineClubInvite(c.env.DB, {
    inviteId,
    userId: currentUser.id,
  });

  if (!result.ok) {
    throw new ApiError(404, 'INVITE_NOT_FOUND', 'Invite not found');
  }

  return c.json({ data: { declined: true } }, 200);
});

clubsRoutes.get('/invite/:inviteCode', async (c) => {
  const viewer = c.get('authUser');
  const inviteCode = c.req.param('inviteCode');
  const preview = await getClubInvitePreview(c.env.DB, {
    inviteCode,
    viewerId: viewer?.id ?? null,
  });

  if (!preview) {
    throw new ApiError(404, 'NOT_FOUND', 'Invite link not found');
  }

  return c.json({ data: { preview } }, 200);
});

clubsRoutes.post('/invite/:inviteCode/join', requireAuth, requireOnboarded, async (c) => {
  const currentUser = c.get('authUser')!;
  const inviteCode = c.req.param('inviteCode');
  const result = await joinClubByInviteCode(c.env.DB, {
    inviteCode,
    userId: currentUser.id,
  });

  if (!result.ok) {
    throw new ApiError(404, 'NOT_FOUND', 'Invite link not found');
  }

  return c.json({ data: { club: result.club } }, 200);
});

// ============================================================
// CLUB-SCOPED ROUTES (/:slug)
// ============================================================

clubsRoutes.get('/:slug', async (c) => {
  const viewer = c.get('authUser');
  const slug = c.req.param('slug');
  const club = await getClubDetail(c.env.DB, {
    slugOrId: slug,
    viewerId: viewer?.id ?? null,
  });

  if (!club) {
    throw new ApiError(404, 'NOT_FOUND', 'Book club not found');
  }

  return c.json({ data: { club } }, 200);
});

clubsRoutes.patch('/:slug', requireAuth, requireOnboarded, async (c) => {
  const currentUser = c.get('authUser')!;
  const slug = c.req.param('slug');
  const body = await parseJsonObject(c.req.raw);

  let name: string | undefined;
  if (body.name !== undefined) {
    if (typeof body.name !== 'string') {
      throw new ApiError(400, 'INVALID_CLUB_NAME', 'Club name must be a string');
    }
    const nameCheck = validateClubName(body.name);
    if (!nameCheck.ok) {
      throw new ApiError(400, 'INVALID_CLUB_NAME', nameCheck.error);
    }
    name = nameCheck.value;
  }

  let description: string | undefined;
  if (body.description !== undefined) {
    if (body.description !== null && typeof body.description !== 'string') {
      throw new ApiError(400, 'INVALID_CLUB_DESCRIPTION', 'Description must be a string');
    }
    const descCheck = validateClubDescription(body.description);
    if (!descCheck.ok) {
      throw new ApiError(400, 'INVALID_CLUB_DESCRIPTION', descCheck.error);
    }
    description = descCheck.value;
  }

  let visibility: ClubVisibility | undefined;
  if (body.visibility !== undefined) {
    if (!isClubVisibility(body.visibility)) {
      throw new ApiError(
        400,
        'INVALID_CLUB_VISIBILITY',
        'Visibility must be public or private',
      );
    }
    visibility = body.visibility;
  }

  const result = await updateClub(c.env.DB, {
    slugOrId: slug,
    actorId: currentUser.id,
    name,
    description,
    visibility,
  });

  if (!result.ok) {
    if (result.code === 'FORBIDDEN') {
      throw new ApiError(403, 'FORBIDDEN', 'Only the club owner can update club settings');
    }
    throw new ApiError(404, 'NOT_FOUND', 'Book club not found');
  }

  return c.json({ data: { club: result.club } }, 200);
});

clubsRoutes.delete('/:slug', requireAuth, requireOnboarded, async (c) => {
  const currentUser = c.get('authUser')!;
  const slug = c.req.param('slug');
  const result = await deleteClub(c.env.DB, {
    slugOrId: slug,
    actorId: currentUser.id,
  });

  if (!result.ok) {
    if (result.code === 'FORBIDDEN') {
      throw new ApiError(403, 'FORBIDDEN', 'Only the club owner can delete this club');
    }
    throw new ApiError(404, 'NOT_FOUND', 'Book club not found');
  }

  return c.json({ data: { deleted: true } }, 200);
});

clubsRoutes.post('/:slug/join', requireAuth, requireOnboarded, async (c) => {
  const currentUser = c.get('authUser')!;
  const slug = c.req.param('slug');
  const result = await joinPublicClub(c.env.DB, {
    slugOrId: slug,
    userId: currentUser.id,
  });

  if (!result.ok) {
    throw new ApiError(404, 'NOT_FOUND', 'Book club not found');
  }

  return c.json({ data: { club: result.club } }, 200);
});

clubsRoutes.post('/:slug/leave', requireAuth, requireOnboarded, async (c) => {
  const currentUser = c.get('authUser')!;
  const slug = c.req.param('slug');
  const result = await leaveClub(c.env.DB, {
    slugOrId: slug,
    userId: currentUser.id,
  });

  if (!result.ok) {
    if (result.code === 'OWNER_CANNOT_LEAVE') {
      throw new ApiError(
        409,
        'OWNER_CANNOT_LEAVE',
        'Club owner cannot leave without deleting the club',
      );
    }
    if (result.code === 'NOT_A_MEMBER') {
      throw new ApiError(404, 'NOT_A_MEMBER', 'You are not a member of this club');
    }
    throw new ApiError(404, 'NOT_FOUND', 'Book club not found');
  }

  return c.json({ data: { left: true } }, 200);
});

clubsRoutes.get('/:slug/members', async (c) => {
  const viewer = c.get('authUser');
  const slug = c.req.param('slug');
  const result = await listClubMembers(c.env.DB, {
    slugOrId: slug,
    viewerId: viewer?.id ?? null,
  });

  if (!result.ok) {
    throw new ApiError(404, 'NOT_FOUND', 'Book club not found');
  }

  return c.json({ data: { members: result.members } }, 200);
});

clubsRoutes.delete('/:slug/members/:handle', requireAuth, requireOnboarded, async (c) => {
  const currentUser = c.get('authUser')!;
  const slug = c.req.param('slug');
  const handle = c.req.param('handle');
  const result = await removeClubMember(c.env.DB, {
    slugOrId: slug,
    actorId: currentUser.id,
    targetHandleOrId: handle,
  });

  if (!result.ok) {
    if (result.code === 'FORBIDDEN') {
      throw new ApiError(403, 'FORBIDDEN', 'Only the club owner can remove members');
    }
    if (result.code === 'CANNOT_REMOVE_OWNER') {
      throw new ApiError(409, 'CANNOT_REMOVE_OWNER', 'Cannot remove the club owner');
    }
    if (result.code === 'MEMBER_NOT_FOUND') {
      throw new ApiError(404, 'MEMBER_NOT_FOUND', 'Member not found');
    }
    throw new ApiError(404, 'NOT_FOUND', 'Book club not found');
  }

  return c.json({ data: { removed: true } }, 200);
});

clubsRoutes.post('/:slug/invites', requireAuth, requireOnboarded, async (c) => {
  const currentUser = c.get('authUser')!;
  const slug = c.req.param('slug');
  const body = await parseJsonObject(c.req.raw);

  if (typeof body.handle !== 'string' || body.handle.trim().length === 0) {
    throw new ApiError(400, 'INVALID_HANDLE', 'handle is required');
  }

  const result = await inviteUserToClub(c.env.DB, {
    slugOrId: slug,
    inviterId: currentUser.id,
    targetHandle: body.handle,
  });

  if (!result.ok) {
    if (result.code === 'FORBIDDEN') {
      throw new ApiError(403, 'FORBIDDEN', 'Only the club owner can send invites');
    }
    if (result.code === 'USER_NOT_FOUND') {
      throw new ApiError(404, 'USER_NOT_FOUND', 'User not found');
    }
    if (result.code === 'ALREADY_MEMBER') {
      throw new ApiError(409, 'ALREADY_MEMBER', 'User is already a member of this club');
    }
    if (result.code === 'INVITE_ALREADY_PENDING') {
      throw new ApiError(409, 'INVITE_ALREADY_PENDING', 'An invite is already pending for this user');
    }
    throw new ApiError(404, 'NOT_FOUND', 'Book club not found');
  }

  return c.json({ data: { invite: result.invite } }, 201);
});

clubsRoutes.post('/:slug/invite-link/rotate', requireAuth, requireOnboarded, async (c) => {
  const currentUser = c.get('authUser')!;
  const slug = c.req.param('slug');
  const result = await rotateClubInviteLink(c.env.DB, {
    slugOrId: slug,
    actorId: currentUser.id,
  });

  if (!result.ok) {
    if (result.code === 'FORBIDDEN') {
      throw new ApiError(403, 'FORBIDDEN', 'Only the club owner can rotate invite links');
    }
    if (result.code === 'NOT_PRIVATE_CLUB') {
      throw new ApiError(400, 'NOT_PRIVATE_CLUB', 'Invite links are only for private clubs');
    }
    throw new ApiError(404, 'NOT_FOUND', 'Book club not found');
  }

  return c.json({ data: { club: result.club } }, 200);
});

// ============================================================
// ACTIVE BOOK & PAST READS
// ============================================================

clubsRoutes.put('/:slug/active-book', requireAuth, requireOnboarded, async (c) => {
  const currentUser = c.get('authUser')!;
  const slug = c.req.param('slug');
  const body = await parseJsonObject(c.req.raw);

  const book = parseClubBookSnapshot(body.book);

  if (
    body.pacingNote !== undefined &&
    body.pacingNote !== null &&
    typeof body.pacingNote !== 'string'
  ) {
    throw new ApiError(400, 'INVALID_PACING_NOTE', 'pacingNote must be a string or null');
  }
  const pacingCheck = validatePacingNote(body.pacingNote);
  if (!pacingCheck.ok) {
    throw new ApiError(400, 'INVALID_PACING_NOTE', pacingCheck.error);
  }

  if (
    body.targetFinishDate !== undefined &&
    body.targetFinishDate !== null &&
    typeof body.targetFinishDate !== 'string'
  ) {
    throw new ApiError(
      400,
      'INVALID_TARGET_FINISH_DATE',
      'targetFinishDate must be a string or null',
    );
  }
  const dateCheck = validateTargetFinishDate(body.targetFinishDate);
  if (!dateCheck.ok) {
    throw new ApiError(400, 'INVALID_TARGET_FINISH_DATE', dateCheck.error);
  }

  let previousReadStatus: 'completed' | 'archived' | undefined;
  if (body.previousReadStatus !== undefined) {
    if (body.previousReadStatus !== 'completed' && body.previousReadStatus !== 'archived') {
      throw new ApiError(
        400,
        'INVALID_READ_STATUS',
        'previousReadStatus must be completed or archived',
      );
    }
    previousReadStatus = body.previousReadStatus;
  }

  const result = await setClubActiveBook(c.env.DB, {
    slugOrId: slug,
    actorId: currentUser.id,
    book,
    pacingNote: pacingCheck.value,
    targetFinishDate: dateCheck.value,
    previousReadStatus,
  });

  if (!result.ok) {
    if (result.code === 'FORBIDDEN') {
      throw new ApiError(403, 'FORBIDDEN', 'Only the club owner can set the active book');
    }
    throw new ApiError(404, 'NOT_FOUND', 'Book club not found');
  }

  return c.json({ data: { read: result.read, club: result.club } }, 200);
});

clubsRoutes.patch('/:slug/active-book', requireAuth, requireOnboarded, async (c) => {
  const currentUser = c.get('authUser')!;
  const slug = c.req.param('slug');
  const body = await parseJsonObject(c.req.raw);

  let pacingNote: string | null | undefined;
  if (body.pacingNote !== undefined) {
    if (body.pacingNote !== null && typeof body.pacingNote !== 'string') {
      throw new ApiError(400, 'INVALID_PACING_NOTE', 'pacingNote must be a string or null');
    }
    const pacingCheck = validatePacingNote(body.pacingNote);
    if (!pacingCheck.ok) {
      throw new ApiError(400, 'INVALID_PACING_NOTE', pacingCheck.error);
    }
    pacingNote = pacingCheck.value;
  }

  let targetFinishDate: string | null | undefined;
  if (body.targetFinishDate !== undefined) {
    if (body.targetFinishDate !== null && typeof body.targetFinishDate !== 'string') {
      throw new ApiError(
        400,
        'INVALID_TARGET_FINISH_DATE',
        'targetFinishDate must be a string or null',
      );
    }
    const dateCheck = validateTargetFinishDate(body.targetFinishDate);
    if (!dateCheck.ok) {
      throw new ApiError(400, 'INVALID_TARGET_FINISH_DATE', dateCheck.error);
    }
    targetFinishDate = dateCheck.value;
  }

  const result = await updateClubActiveBook(c.env.DB, {
    slugOrId: slug,
    actorId: currentUser.id,
    input: { pacingNote, targetFinishDate },
  });

  if (!result.ok) {
    if (result.code === 'FORBIDDEN') {
      throw new ApiError(403, 'FORBIDDEN', 'Only the club owner can update the active book');
    }
    if (result.code === 'NO_ACTIVE_BOOK') {
      throw new ApiError(404, 'NO_ACTIVE_BOOK', 'This club does not have an active book');
    }
    throw new ApiError(404, 'NOT_FOUND', 'Book club not found');
  }

  return c.json({ data: { read: result.read, club: result.club } }, 200);
});

clubsRoutes.delete('/:slug/active-book', requireAuth, requireOnboarded, async (c) => {
  const currentUser = c.get('authUser')!;
  const slug = c.req.param('slug');
  const queryStatus = c.req.query('status');
  const body = await parseOptionalJsonObject(c.req.raw);
  const rawStatus = body?.status ?? queryStatus;

  let status: 'completed' | 'archived' | undefined;
  if (rawStatus !== undefined) {
    if (rawStatus !== 'completed' && rawStatus !== 'archived') {
      throw new ApiError(
        400,
        'INVALID_READ_STATUS',
        'status must be completed or archived',
      );
    }
    status = rawStatus;
  }

  const result = await clearClubActiveBook(c.env.DB, {
    slugOrId: slug,
    actorId: currentUser.id,
    status,
  });

  if (!result.ok) {
    if (result.code === 'FORBIDDEN') {
      throw new ApiError(403, 'FORBIDDEN', 'Only the club owner can clear the active book');
    }
    throw new ApiError(404, 'NOT_FOUND', 'Book club not found');
  }

  return c.json({ data: { cleared: true, club: result.club } }, 200);
});

clubsRoutes.get('/:slug/reads', async (c) => {
  const viewer = c.get('authUser');
  const slug = c.req.param('slug');
  const result = await listClubReads(c.env.DB, {
    slugOrId: slug,
    viewerId: viewer?.id ?? null,
  });

  if (!result.ok) {
    throw new ApiError(404, 'NOT_FOUND', 'Book club not found');
  }

  return c.json({ data: { reads: result.reads } }, 200);
});

// ============================================================
// DISCUSSION POSTS & THREADED REPLIES
// ============================================================

clubsRoutes.get('/:slug/posts', async (c) => {
  const viewer = c.get('authUser');
  const slug = c.req.param('slug');
  const readId = c.req.query('readId') ?? null;
  const { cursor, limit } = parsePaginationQuery(c);

  const result = await listClubPosts(c.env.DB, {
    slugOrId: slug,
    viewerId: viewer?.id ?? null,
    readId,
    cursor,
    limit,
  });

  if (!result.ok) {
    throw new ApiError(404, 'NOT_FOUND', 'Book club not found');
  }

  return c.json({ data: result.page }, 200);
});

clubsRoutes.post('/:slug/posts', requireAuth, requireOnboarded, async (c) => {
  const currentUser = c.get('authUser')!;
  const slug = c.req.param('slug');
  const body = await parseJsonObject(c.req.raw);

  if (typeof body.body !== 'string') {
    throw new ApiError(400, 'INVALID_POST_BODY', 'body is required');
  }
  const bodyCheck = validateClubPostBody(body.body);
  if (!bodyCheck.ok) {
    throw new ApiError(400, 'INVALID_POST_BODY', bodyCheck.error);
  }

  if (body.containsSpoilers !== undefined && typeof body.containsSpoilers !== 'boolean') {
    throw new ApiError(400, 'INVALID_INPUT', 'containsSpoilers must be a boolean');
  }

  let readId: string | null | undefined;
  if (body.readId !== undefined) {
    if (body.readId !== null && typeof body.readId !== 'string') {
      throw new ApiError(400, 'INVALID_READ_ID', 'readId must be a string or null');
    }
    readId = body.readId;
  }

  const result = await createClubPost(c.env.DB, {
    slugOrId: slug,
    authorId: currentUser.id,
    input: {
      body: bodyCheck.value,
      containsSpoilers: body.containsSpoilers ?? false,
      readId,
    },
  });

  if (!result.ok) {
    if (result.code === 'MEMBERSHIP_REQUIRED') {
      throw new ApiError(403, 'MEMBERSHIP_REQUIRED', 'Join this club to post discussions');
    }
    if (result.code === 'INVALID_READ_ID') {
      throw new ApiError(400, 'INVALID_READ_ID', 'Specified read does not belong to this club');
    }
    throw new ApiError(404, 'NOT_FOUND', 'Book club not found');
  }

  return c.json({ data: { post: result.post } }, 201);
});

clubsRoutes.patch('/:slug/posts/:postId', requireAuth, requireOnboarded, async (c) => {
  const currentUser = c.get('authUser')!;
  const slug = c.req.param('slug');
  const postId = c.req.param('postId');
  const body = await parseJsonObject(c.req.raw);

  let nextBody: string | undefined;
  if (body.body !== undefined) {
    if (typeof body.body !== 'string') {
      throw new ApiError(400, 'INVALID_POST_BODY', 'body must be a string');
    }
    const bodyCheck = validateClubPostBody(body.body);
    if (!bodyCheck.ok) {
      throw new ApiError(400, 'INVALID_POST_BODY', bodyCheck.error);
    }
    nextBody = bodyCheck.value;
  }

  if (body.containsSpoilers !== undefined && typeof body.containsSpoilers !== 'boolean') {
    throw new ApiError(400, 'INVALID_INPUT', 'containsSpoilers must be a boolean');
  }

  const result = await updateClubPost(c.env.DB, {
    slugOrId: slug,
    postId,
    actorId: currentUser.id,
    input: {
      body: nextBody,
      containsSpoilers: body.containsSpoilers,
    },
  });

  if (!result.ok) {
    if (result.code === 'FORBIDDEN') {
      throw new ApiError(403, 'FORBIDDEN', 'You can only edit your own posts');
    }
    if (result.code === 'POST_NOT_FOUND') {
      throw new ApiError(404, 'POST_NOT_FOUND', 'Post not found');
    }
    throw new ApiError(404, 'NOT_FOUND', 'Book club not found');
  }

  return c.json({ data: { post: result.post } }, 200);
});

clubsRoutes.delete('/:slug/posts/:postId', requireAuth, requireOnboarded, async (c) => {
  const currentUser = c.get('authUser')!;
  const slug = c.req.param('slug');
  const postId = c.req.param('postId');

  const result = await deleteClubPost(c.env.DB, {
    slugOrId: slug,
    postId,
    actorId: currentUser.id,
  });

  if (!result.ok) {
    if (result.code === 'FORBIDDEN') {
      throw new ApiError(403, 'FORBIDDEN', 'You cannot delete this post');
    }
    if (result.code === 'POST_NOT_FOUND') {
      throw new ApiError(404, 'POST_NOT_FOUND', 'Post not found');
    }
    throw new ApiError(404, 'NOT_FOUND', 'Book club not found');
  }

  return c.json({ data: { deleted: true } }, 200);
});

clubsRoutes.get('/:slug/posts/:postId/replies', async (c) => {
  const viewer = c.get('authUser');
  const slug = c.req.param('slug');
  const postId = c.req.param('postId');

  const result = await listClubPostReplies(c.env.DB, {
    slugOrId: slug,
    postId,
    viewerId: viewer?.id ?? null,
  });

  if (!result.ok) {
    if (result.code === 'POST_NOT_FOUND') {
      throw new ApiError(404, 'POST_NOT_FOUND', 'Post not found');
    }
    throw new ApiError(404, 'NOT_FOUND', 'Book club not found');
  }

  return c.json({ data: { replies: result.replies } }, 200);
});

clubsRoutes.post('/:slug/posts/:postId/replies', requireAuth, requireOnboarded, async (c) => {
  const currentUser = c.get('authUser')!;
  const slug = c.req.param('slug');
  const postId = c.req.param('postId');
  const body = await parseJsonObject(c.req.raw);

  if (typeof body.body !== 'string') {
    throw new ApiError(400, 'INVALID_REPLY_BODY', 'body is required');
  }
  const bodyCheck = validateClubReplyBody(body.body);
  if (!bodyCheck.ok) {
    throw new ApiError(400, 'INVALID_REPLY_BODY', bodyCheck.error);
  }

  let parentReplyId: string | null | undefined;
  if (body.parentReplyId !== undefined) {
    if (body.parentReplyId !== null && typeof body.parentReplyId !== 'string') {
      throw new ApiError(400, 'INVALID_PARENT_REPLY', 'parentReplyId must be a string or null');
    }
    parentReplyId = body.parentReplyId;
  }

  const result = await createClubPostReply(c.env.DB, {
    slugOrId: slug,
    postId,
    authorId: currentUser.id,
    input: {
      body: bodyCheck.value,
      parentReplyId,
    },
  });

  if (!result.ok) {
    if (result.code === 'MEMBERSHIP_REQUIRED') {
      throw new ApiError(403, 'MEMBERSHIP_REQUIRED', 'Join this club to reply to discussions');
    }
    if (result.code === 'INVALID_PARENT_REPLY') {
      throw new ApiError(400, 'INVALID_PARENT_REPLY', 'Parent reply not found in this post');
    }
    if (result.code === 'POST_NOT_FOUND') {
      throw new ApiError(404, 'POST_NOT_FOUND', 'Post not found');
    }
    throw new ApiError(404, 'NOT_FOUND', 'Book club not found');
  }

  return c.json({ data: { reply: result.reply, replyCount: result.replyCount } }, 201);
});

clubsRoutes.delete('/:slug/replies/:replyId', requireAuth, requireOnboarded, async (c) => {
  const currentUser = c.get('authUser')!;
  const slug = c.req.param('slug');
  const replyId = c.req.param('replyId');

  const result = await deleteClubPostReply(c.env.DB, {
    slugOrId: slug,
    replyId,
    actorId: currentUser.id,
  });

  if (!result.ok) {
    if (result.code === 'FORBIDDEN') {
      throw new ApiError(403, 'FORBIDDEN', 'You cannot delete this reply');
    }
    if (result.code === 'REPLY_NOT_FOUND') {
      throw new ApiError(404, 'REPLY_NOT_FOUND', 'Reply not found');
    }
    throw new ApiError(404, 'NOT_FOUND', 'Book club not found');
  }

  return c.json({ data: { deleted: true, replyCount: result.replyCount } }, 200);
});

clubsRoutes.put(
  '/:slug/posts/:postId/reactions/:reaction',
  requireAuth,
  requireOnboarded,
  async (c) => {
    const currentUser = c.get('authUser')!;
    const slug = c.req.param('slug');
    const postId = c.req.param('postId');
    const reaction = c.req.param('reaction');

    if (!isReactionKind(reaction)) {
      throw new ApiError(400, 'INVALID_REACTION', 'Invalid reaction kind');
    }

    const result = await addClubPostReaction(c.env.DB, {
      slugOrId: slug,
      postId,
      userId: currentUser.id,
      reaction,
    });

    if (!result.ok) {
      if (result.code === 'POST_NOT_FOUND') {
        throw new ApiError(404, 'POST_NOT_FOUND', 'Post not found');
      }
      throw new ApiError(404, 'NOT_FOUND', 'Book club not found');
    }

    return c.json({ data: result.result }, 200);
  },
);

clubsRoutes.delete(
  '/:slug/posts/:postId/reactions/:reaction',
  requireAuth,
  requireOnboarded,
  async (c) => {
    const currentUser = c.get('authUser')!;
    const slug = c.req.param('slug');
    const postId = c.req.param('postId');
    const reaction = c.req.param('reaction');

    if (!isReactionKind(reaction)) {
      throw new ApiError(400, 'INVALID_REACTION', 'Invalid reaction kind');
    }

    const result = await removeClubPostReaction(c.env.DB, {
      slugOrId: slug,
      postId,
      userId: currentUser.id,
      reaction,
    });

    if (!result.ok) {
      if (result.code === 'POST_NOT_FOUND') {
        throw new ApiError(404, 'POST_NOT_FOUND', 'Post not found');
      }
      throw new ApiError(404, 'NOT_FOUND', 'Book club not found');
    }

    return c.json({ data: result.result }, 200);
  },
);

clubsRoutes.put('/:slug/replies/:replyId/like', requireAuth, requireOnboarded, async (c) => {
  const currentUser = c.get('authUser')!;
  const slug = c.req.param('slug');
  const replyId = c.req.param('replyId');

  const result = await likeClubReply(c.env.DB, {
    slugOrId: slug,
    replyId,
    userId: currentUser.id,
  });

  if (!result.ok) {
    if (result.code === 'REPLY_NOT_FOUND') {
      throw new ApiError(404, 'REPLY_NOT_FOUND', 'Reply not found');
    }
    throw new ApiError(404, 'NOT_FOUND', 'Book club not found');
  }

  return c.json({ data: result.result }, 200);
});

clubsRoutes.delete('/:slug/replies/:replyId/like', requireAuth, requireOnboarded, async (c) => {
  const currentUser = c.get('authUser')!;
  const slug = c.req.param('slug');
  const replyId = c.req.param('replyId');

  const result = await unlikeClubReply(c.env.DB, {
    slugOrId: slug,
    replyId,
    userId: currentUser.id,
  });

  if (!result.ok) {
    if (result.code === 'REPLY_NOT_FOUND') {
      throw new ApiError(404, 'REPLY_NOT_FOUND', 'Reply not found');
    }
    throw new ApiError(404, 'NOT_FOUND', 'Book club not found');
  }

  return c.json({ data: result.result }, 200);
});
