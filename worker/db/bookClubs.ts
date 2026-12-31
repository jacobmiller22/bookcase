import {
  isValidClubSlug,
  slugifyClubName,
  type BookClubDetail,
  type BookClubHubSnapshot,
  type BookClubInvite,
  type BookClubInvitePreview,
  type BookClubMember,
  type BookClubPost,
  type BookClubPostReply,
  type BookClubPostsPage,
  type BookClubRead,
  type BookClubSummary,
  type ClubBookSnapshot,
  type ClubPostReactionResult,
  type ClubReplyLikeResult,
  type ClubRole,
  type ClubVisibility,
  type CreateClubPostInput,
  type CreateClubReplyInput,
  type SetActiveBookInput,
  type UpdateActiveBookInput,
  type UpdateClubPostInput,
} from '../../src/domain/bookClubs';
import {
  REACTION_KINDS,
  type PostReactionSummary,
  type ReactionKind,
} from '../../src/domain/posts';
import type {
  BookClubInviteRow,
  BookClubMemberRow,
  BookClubPostReplyRow,
  BookClubPostRow,
  BookClubReadRow,
  BookClubRow,
  UserRow,
} from './types';

export interface ClubCursor {
  readonly timestamp: string;
  readonly id: string;
}

export function encodeClubCursor(timestamp: string, id: string): string {
  return `${timestamp}|${id}`;
}

export function decodeClubCursor(raw: string): ClubCursor | null {
  const parts = raw.split('|');
  if (parts.length !== 2) {
    return null;
  }
  const [timestamp, id] = parts;
  if (!timestamp || !id || timestamp.trim().length === 0 || id.trim().length === 0) {
    return null;
  }
  if (Number.isNaN(Date.parse(timestamp))) {
    return null;
  }
  return { timestamp, id };
}

function generateInviteCode(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  let binary = '';
  for (const b of bytes) {
    binary += String.fromCharCode(b);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function generateShortSuffix(): string {
  const bytes = new Uint8Array(3);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

function escapeLikePattern(raw: string): string {
  return raw.replace(/[\\%_]/g, '\\$&');
}

function normalizeLimit(raw: number | undefined, fallback = 20, max = 50): number {
  if (raw === undefined || !Number.isFinite(raw)) return fallback;
  return Math.min(Math.max(Math.trunc(raw), 1), max);
}

function parseAuthorsJson(raw: string): readonly string[] {
  try {
    const parsed: unknown = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      return parsed.filter((item): item is string => typeof item === 'string');
    }
    return [];
  } catch {
    return [];
  }
}

function mapReadRow(row: BookClubReadRow): BookClubRead {
  return {
    id: row.id,
    clubId: row.club_id,
    workKey: row.work_key,
    isbn13: row.isbn13,
    title: row.title,
    authors: parseAuthorsJson(row.authors_json),
    coverUrl: row.cover_url,
    publishedYear: row.published_year,
    pageCount: row.page_count,
    pacingNote: row.pacing_note,
    targetFinishDate: row.target_finish_date,
    status: row.status,
    startedAt: row.started_at,
    endedAt: row.ended_at,
    setByUserId: row.set_by_user_id,
  };
}

interface JoinedClubRow extends BookClubRow {
  readonly owner_handle: string | null;
  readonly owner_display_name: string;
  readonly owner_avatar_url: string | null;
  readonly member_count: number;
  readonly viewer_role: ClubRole | null;
  readonly past_read_count: number;
  readonly ar_id: string | null;
  readonly ar_club_id: string | null;
  readonly ar_work_key: string | null;
  readonly ar_isbn13: string | null;
  readonly ar_title: string | null;
  readonly ar_authors_json: string | null;
  readonly ar_cover_url: string | null;
  readonly ar_published_year: number | null;
  readonly ar_page_count: number | null;
  readonly ar_pacing_note: string | null;
  readonly ar_target_finish_date: string | null;
  readonly ar_status: BookClubReadRow['status'] | null;
  readonly ar_started_at: string | null;
  readonly ar_ended_at: string | null;
  readonly ar_set_by_user_id: string | null;
}

const CLUB_JOIN_SELECT = `
  SELECT c.*,
         u.handle AS owner_handle,
         u.display_name AS owner_display_name,
         u.avatar_url AS owner_avatar_url,
         (SELECT COUNT(*) FROM book_club_members m WHERE m.club_id = c.id) AS member_count,
         (SELECT m.role FROM book_club_members m WHERE m.club_id = c.id AND m.user_id = ?) AS viewer_role,
         (SELECT COUNT(*) FROM book_club_reads r WHERE r.club_id = c.id AND r.status IN ('completed', 'archived')) AS past_read_count,
         ar.id AS ar_id,
         ar.club_id AS ar_club_id,
         ar.work_key AS ar_work_key,
         ar.isbn13 AS ar_isbn13,
         ar.title AS ar_title,
         ar.authors_json AS ar_authors_json,
         ar.cover_url AS ar_cover_url,
         ar.published_year AS ar_published_year,
         ar.page_count AS ar_page_count,
         ar.pacing_note AS ar_pacing_note,
         ar.target_finish_date AS ar_target_finish_date,
         ar.status AS ar_status,
         ar.started_at AS ar_started_at,
         ar.ended_at AS ar_ended_at,
         ar.set_by_user_id AS ar_set_by_user_id
  FROM book_clubs c
  INNER JOIN users u ON u.id = c.owner_id
  LEFT JOIN book_club_reads ar ON ar.id = c.active_read_id AND ar.status = 'active'
`;

function mapJoinedClubToSummary(row: JoinedClubRow): BookClubSummary {
  const activeRead: BookClubRead | null =
    row.ar_id !== null &&
    row.ar_club_id !== null &&
    row.ar_title !== null &&
    row.ar_status !== null &&
    row.ar_started_at !== null &&
    row.ar_set_by_user_id !== null
      ? {
          id: row.ar_id,
          clubId: row.ar_club_id,
          workKey: row.ar_work_key,
          isbn13: row.ar_isbn13,
          title: row.ar_title,
          authors: parseAuthorsJson(row.ar_authors_json ?? '[]'),
          coverUrl: row.ar_cover_url,
          publishedYear: row.ar_published_year,
          pageCount: row.ar_page_count,
          pacingNote: row.ar_pacing_note,
          targetFinishDate: row.ar_target_finish_date,
          status: row.ar_status,
          startedAt: row.ar_started_at,
          endedAt: row.ar_ended_at,
          setByUserId: row.ar_set_by_user_id,
        }
      : null;

  return {
    id: row.id,
    slug: row.slug,
    name: row.name,
    description: row.description,
    visibility: row.visibility,
    owner: {
      id: row.owner_id,
      handle: row.owner_handle ?? '',
      displayName: row.owner_display_name,
      avatarUrl: row.owner_avatar_url,
    },
    activeRead,
    memberCount: Number(row.member_count ?? 0),
    viewerRole: row.viewer_role ?? null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapJoinedClubToDetail(row: JoinedClubRow): BookClubDetail {
  const summary = mapJoinedClubToSummary(row);
  return {
    ...summary,
    inviteCode:
      row.visibility === 'private' && row.viewer_role === 'owner'
        ? row.invite_code
        : null,
    pastReadCount: Number(row.past_read_count ?? 0),
  };
}

async function fetchJoinedClubBySlugOrId(
  db: D1Database,
  slugOrId: string,
  viewerId: string | null,
): Promise<JoinedClubRow | null> {
  const normalized = slugOrId.trim().toLowerCase();
  const exact = slugOrId.trim();
  const row = await db
    .prepare(
      `${CLUB_JOIN_SELECT}
       WHERE (c.slug = ? OR c.id = ?) AND c.deleted_at IS NULL
       LIMIT 1`,
    )
    .bind(viewerId, normalized, exact)
    .first<JoinedClubRow>();
  return row ?? null;
}

function isClubVisibleToViewer(row: JoinedClubRow | null): row is JoinedClubRow {
  if (!row) return false;
  if (row.visibility === 'private' && row.viewer_role === null) {
    return false;
  }
  return true;
}

async function resolveUniqueClubSlug(
  db: D1Database,
  name: string,
  customSlug?: string,
): Promise<{ ok: true; slug: string } | { ok: false; code: 'SLUG_TAKEN' }> {
  if (customSlug !== undefined) {
    const existing = await db
      .prepare('SELECT id FROM book_clubs WHERE slug = ? LIMIT 1')
      .bind(customSlug)
      .first<{ id: string }>();
    if (existing) {
      return { ok: false, code: 'SLUG_TAKEN' };
    }
    return { ok: true, slug: customSlug };
  }

  let base = slugifyClubName(name);
  if (!isValidClubSlug(base)) {
    base = `club-${generateShortSuffix()}`;
  }

  for (let attempt = 0; attempt < 6; attempt += 1) {
    const candidate =
      attempt === 0
        ? base
        : `${base.slice(0, 73).replace(/-+$/g, '')}-${generateShortSuffix()}`;
    const existing = await db
      .prepare('SELECT id FROM book_clubs WHERE slug = ? LIMIT 1')
      .bind(candidate)
      .first<{ id: string }>();
    if (!existing) {
      return { ok: true, slug: candidate };
    }
  }

  return { ok: true, slug: `club-${crypto.randomUUID().slice(0, 8)}` };
}

export async function getClubHub(
  db: D1Database,
  params: {
    readonly viewerId: string | null;
    readonly query?: string | null;
    readonly cursor?: ClubCursor | null;
    readonly limit?: number;
  },
): Promise<BookClubHubSnapshot> {
  const limit = normalizeLimit(params.limit, 20, 50);
  const fetchLimit = limit + 1;

  let myClubs: BookClubSummary[] = [];
  let pendingInviteCount = 0;

  if (params.viewerId !== null) {
    const myResult = await db
      .prepare(
        `${CLUB_JOIN_SELECT}
         INNER JOIN book_club_members mym ON mym.club_id = c.id AND mym.user_id = ?
         WHERE c.deleted_at IS NULL
         ORDER BY c.updated_at DESC, c.id DESC`,
      )
      .bind(params.viewerId, params.viewerId)
      .all<JoinedClubRow>();
    myClubs = myResult.results.map(mapJoinedClubToSummary);

    const inviteCountRow = await db
      .prepare(
        `SELECT COUNT(*) AS cnt
         FROM book_club_invites i
         INNER JOIN book_clubs c ON c.id = i.club_id
         WHERE i.invitee_id = ? AND i.status = 'pending' AND c.deleted_at IS NULL`,
      )
      .bind(params.viewerId)
      .first<{ cnt: number }>();
    pendingInviteCount = Number(inviteCountRow?.cnt ?? 0);
  }

  const whereClauses: string[] = [
    `c.visibility = 'public'`,
    `c.deleted_at IS NULL`,
  ];
  const bindings: unknown[] = [params.viewerId];

  const trimmedQuery = params.query?.trim().toLowerCase() ?? '';
  if (trimmedQuery.length > 0) {
    const pattern = `%${escapeLikePattern(trimmedQuery)}%`;
    whereClauses.push(`(LOWER(c.name) LIKE ? ESCAPE '\\' OR LOWER(c.description) LIKE ? ESCAPE '\\')`);
    bindings.push(pattern, pattern);
  }

  if (params.cursor) {
    whereClauses.push(`(c.updated_at < ? OR (c.updated_at = ? AND c.id < ?))`);
    bindings.push(params.cursor.timestamp, params.cursor.timestamp, params.cursor.id);
  }

  bindings.push(fetchLimit);

  const discoverResult = await db
    .prepare(
      `${CLUB_JOIN_SELECT}
       WHERE ${whereClauses.join(' AND ')}
       ORDER BY c.updated_at DESC, c.id DESC
       LIMIT ?`,
    )
    .bind(...bindings)
    .all<JoinedClubRow>();

  const rows = discoverResult.results;
  const hasMore = rows.length > limit;
  const pageRows = hasMore ? rows.slice(0, limit) : rows;
  const lastRow = pageRows[pageRows.length - 1];

  return {
    myClubs,
    discoverClubs: pageRows.map(mapJoinedClubToSummary),
    discoverNextCursor:
      hasMore && lastRow ? encodeClubCursor(lastRow.updated_at, lastRow.id) : null,
    pendingInviteCount,
  };
}

export async function createClub(
  db: D1Database,
  params: {
    readonly ownerId: string;
    readonly name: string;
    readonly description: string;
    readonly visibility: ClubVisibility;
    readonly customSlug?: string;
    readonly now?: string;
  },
): Promise<{ ok: true; club: BookClubDetail } | { ok: false; code: 'SLUG_TAKEN' }> {
  const now = params.now ?? new Date().toISOString();
  const slugResult = await resolveUniqueClubSlug(db, params.name, params.customSlug);
  if (!slugResult.ok) {
    return slugResult;
  }

  const clubId = crypto.randomUUID();
  const inviteCode = params.visibility === 'private' ? generateInviteCode() : null;

  await db.batch([
    db
      .prepare(
        `INSERT INTO book_clubs (
           id, slug, name, description, visibility, owner_id, invite_code, active_read_id, created_at, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, NULL, ?, ?)`,
      )
      .bind(
        clubId,
        slugResult.slug,
        params.name,
        params.description,
        params.visibility,
        params.ownerId,
        inviteCode,
        now,
        now,
      ),
    db
      .prepare(
        `INSERT INTO book_club_members (club_id, user_id, role, joined_at)
         VALUES (?, ?, 'owner', ?)`,
      )
      .bind(clubId, params.ownerId, now),
  ]);

  const created = await fetchJoinedClubBySlugOrId(db, clubId, params.ownerId);
  return { ok: true, club: mapJoinedClubToDetail(created!) };
}

export async function getClubDetail(
  db: D1Database,
  params: {
    readonly slugOrId: string;
    readonly viewerId: string | null;
  },
): Promise<BookClubDetail | null> {
  const row = await fetchJoinedClubBySlugOrId(db, params.slugOrId, params.viewerId);
  if (!isClubVisibleToViewer(row)) {
    return null;
  }
  return mapJoinedClubToDetail(row);
}

export async function updateClub(
  db: D1Database,
  params: {
    readonly slugOrId: string;
    readonly actorId: string;
    readonly name?: string;
    readonly description?: string;
    readonly visibility?: ClubVisibility;
    readonly now?: string;
  },
): Promise<
  | { ok: true; club: BookClubDetail }
  | { ok: false; code: 'NOT_FOUND' | 'FORBIDDEN' }
> {
  const existing = await fetchJoinedClubBySlugOrId(db, params.slugOrId, params.actorId);
  if (!isClubVisibleToViewer(existing)) {
    return { ok: false, code: 'NOT_FOUND' };
  }
  if (existing.viewer_role !== 'owner') {
    return { ok: false, code: 'FORBIDDEN' };
  }

  const now = params.now ?? new Date().toISOString();
  const nextName = params.name ?? existing.name;
  const nextDescription = params.description ?? existing.description;
  const nextVisibility = params.visibility ?? existing.visibility;
  const nextInviteCode =
    nextVisibility === 'private' ? (existing.invite_code ?? generateInviteCode()) : null;

  await db
    .prepare(
      `UPDATE book_clubs
       SET name = ?, description = ?, visibility = ?, invite_code = ?, updated_at = ?
       WHERE id = ?`,
    )
    .bind(
      nextName,
      nextDescription,
      nextVisibility,
      nextInviteCode,
      now,
      existing.id,
    )
    .run();

  const updated = await fetchJoinedClubBySlugOrId(db, existing.id, params.actorId);
  return { ok: true, club: mapJoinedClubToDetail(updated!) };
}

export async function deleteClub(
  db: D1Database,
  params: {
    readonly slugOrId: string;
    readonly actorId: string;
    readonly now?: string;
  },
): Promise<{ ok: true } | { ok: false; code: 'NOT_FOUND' | 'FORBIDDEN' }> {
  const existing = await fetchJoinedClubBySlugOrId(db, params.slugOrId, params.actorId);
  if (!isClubVisibleToViewer(existing)) {
    return { ok: false, code: 'NOT_FOUND' };
  }
  if (existing.viewer_role !== 'owner') {
    return { ok: false, code: 'FORBIDDEN' };
  }

  const now = params.now ?? new Date().toISOString();
  await db.batch([
    db
      .prepare(
        `UPDATE book_clubs
         SET deleted_at = ?, updated_at = ?, invite_code = NULL
         WHERE id = ?`,
      )
      .bind(now, now, existing.id),
    db
      .prepare(
        `UPDATE book_club_invites
         SET status = 'revoked', responded_at = ?
         WHERE club_id = ? AND status = 'pending'`,
      )
      .bind(now, existing.id),
  ]);

  return { ok: true };
}

export async function joinPublicClub(
  db: D1Database,
  params: {
    readonly slugOrId: string;
    readonly userId: string;
    readonly now?: string;
  },
): Promise<{ ok: true; club: BookClubDetail } | { ok: false; code: 'NOT_FOUND' }> {
  const existing = await fetchJoinedClubBySlugOrId(db, params.slugOrId, params.userId);
  if (!isClubVisibleToViewer(existing)) {
    return { ok: false, code: 'NOT_FOUND' };
  }

  if (existing.viewer_role === null) {
    const now = params.now ?? new Date().toISOString();
    await db.batch([
      db
        .prepare(
          `INSERT INTO book_club_members (club_id, user_id, role, joined_at)
           VALUES (?, ?, 'member', ?)
           ON CONFLICT (club_id, user_id) DO NOTHING`,
        )
        .bind(existing.id, params.userId, now),
      db
        .prepare(
          `UPDATE book_club_invites
           SET status = 'accepted', responded_at = ?
           WHERE club_id = ? AND invitee_id = ? AND status = 'pending'`,
        )
        .bind(now, existing.id, params.userId),
    ]);
  }

  const updated = await fetchJoinedClubBySlugOrId(db, existing.id, params.userId);
  return { ok: true, club: mapJoinedClubToDetail(updated!) };
}

export async function leaveClub(
  db: D1Database,
  params: {
    readonly slugOrId: string;
    readonly userId: string;
  },
): Promise<
  | { ok: true }
  | { ok: false; code: 'NOT_FOUND' | 'NOT_A_MEMBER' | 'OWNER_CANNOT_LEAVE' }
> {
  const existing = await fetchJoinedClubBySlugOrId(db, params.slugOrId, params.userId);
  if (!isClubVisibleToViewer(existing)) {
    return { ok: false, code: 'NOT_FOUND' };
  }
  if (existing.viewer_role === null) {
    return { ok: false, code: 'NOT_A_MEMBER' };
  }
  if (existing.viewer_role === 'owner') {
    return { ok: false, code: 'OWNER_CANNOT_LEAVE' };
  }

  await db
    .prepare('DELETE FROM book_club_members WHERE club_id = ? AND user_id = ?')
    .bind(existing.id, params.userId)
    .run();

  return { ok: true };
}

type MemberJoinedRow = BookClubMemberRow & {
  readonly user_handle: string | null;
  readonly user_display_name: string;
  readonly user_avatar_url: string | null;
};

export async function listClubMembers(
  db: D1Database,
  params: {
    readonly slugOrId: string;
    readonly viewerId: string | null;
  },
): Promise<{ ok: true; members: readonly BookClubMember[] } | { ok: false; code: 'NOT_FOUND' }> {
  const existing = await fetchJoinedClubBySlugOrId(db, params.slugOrId, params.viewerId);
  if (!isClubVisibleToViewer(existing)) {
    return { ok: false, code: 'NOT_FOUND' };
  }

  const result = await db
    .prepare(
      `SELECT m.club_id, m.user_id, m.role, m.joined_at,
              u.handle AS user_handle,
              u.display_name AS user_display_name,
              u.avatar_url AS user_avatar_url
       FROM book_club_members m
       INNER JOIN users u ON u.id = m.user_id
       WHERE m.club_id = ?
       ORDER BY CASE WHEN m.role = 'owner' THEN 0 ELSE 1 END ASC, m.joined_at ASC`,
    )
    .bind(existing.id)
    .all<MemberJoinedRow>();

  const members: BookClubMember[] = result.results.map((row) => ({
    clubId: row.club_id,
    user: {
      id: row.user_id,
      handle: row.user_handle ?? '',
      displayName: row.user_display_name,
      avatarUrl: row.user_avatar_url,
    },
    role: row.role,
    joinedAt: row.joined_at,
  }));

  return { ok: true, members };
}

export async function removeClubMember(
  db: D1Database,
  params: {
    readonly slugOrId: string;
    readonly actorId: string;
    readonly targetHandleOrId: string;
  },
): Promise<
  | { ok: true }
  | {
      readonly ok: false;
      readonly code: 'NOT_FOUND' | 'FORBIDDEN' | 'MEMBER_NOT_FOUND' | 'CANNOT_REMOVE_OWNER';
    }
> {
  const existing = await fetchJoinedClubBySlugOrId(db, params.slugOrId, params.actorId);
  if (!isClubVisibleToViewer(existing)) {
    return { ok: false, code: 'NOT_FOUND' };
  }
  if (existing.viewer_role !== 'owner') {
    return { ok: false, code: 'FORBIDDEN' };
  }

  const cleaned = params.targetHandleOrId.trim().replace(/^@+/, '');
  const targetUser = await db
    .prepare(
      `SELECT id FROM users
       WHERE LOWER(handle) = LOWER(?) OR id = ?
       LIMIT 1`,
    )
    .bind(cleaned, params.targetHandleOrId.trim())
    .first<{ id: string }>();

  if (!targetUser) {
    return { ok: false, code: 'MEMBER_NOT_FOUND' };
  }
  if (targetUser.id === existing.owner_id) {
    return { ok: false, code: 'CANNOT_REMOVE_OWNER' };
  }

  const delResult = await db
    .prepare('DELETE FROM book_club_members WHERE club_id = ? AND user_id = ?')
    .bind(existing.id, targetUser.id)
    .run();

  if (Number(delResult.meta.changes ?? 0) === 0) {
    return { ok: false, code: 'MEMBER_NOT_FOUND' };
  }

  return { ok: true };
}

type InviteJoinedRow = BookClubInviteRow & {
  readonly inviter_handle: string | null;
  readonly inviter_display_name: string;
  readonly inviter_avatar_url: string | null;
  readonly invitee_handle: string | null;
  readonly invitee_display_name: string;
  readonly invitee_avatar_url: string | null;
};

async function fetchClubInviteById(
  db: D1Database,
  inviteId: string,
  viewerId: string,
): Promise<BookClubInvite | null> {
  const inviteRow = await db
    .prepare(
      `SELECT i.*,
              inv.handle AS inviter_handle,
              inv.display_name AS inviter_display_name,
              inv.avatar_url AS inviter_avatar_url,
              ine.handle AS invitee_handle,
              ine.display_name AS invitee_display_name,
              ine.avatar_url AS invitee_avatar_url
       FROM book_club_invites i
       INNER JOIN users inv ON inv.id = i.inviter_id
       INNER JOIN users ine ON ine.id = i.invitee_id
       WHERE i.id = ?
       LIMIT 1`,
    )
    .bind(inviteId)
    .first<InviteJoinedRow>();

  if (!inviteRow) return null;

  const clubRow = await fetchJoinedClubBySlugOrId(db, inviteRow.club_id, viewerId);
  if (!clubRow) return null;

  return {
    id: inviteRow.id,
    club: mapJoinedClubToSummary(clubRow),
    inviter: {
      id: inviteRow.inviter_id,
      handle: inviteRow.inviter_handle ?? '',
      displayName: inviteRow.inviter_display_name,
      avatarUrl: inviteRow.inviter_avatar_url,
    },
    invitee: {
      id: inviteRow.invitee_id,
      handle: inviteRow.invitee_handle ?? '',
      displayName: inviteRow.invitee_display_name,
      avatarUrl: inviteRow.invitee_avatar_url,
    },
    status: inviteRow.status,
    createdAt: inviteRow.created_at,
    respondedAt: inviteRow.responded_at,
  };
}

export async function inviteUserToClub(
  db: D1Database,
  params: {
    readonly slugOrId: string;
    readonly inviterId: string;
    readonly targetHandle: string;
    readonly now?: string;
  },
): Promise<
  | { ok: true; invite: BookClubInvite }
  | {
      readonly ok: false;
      readonly code:
        | 'NOT_FOUND'
        | 'FORBIDDEN'
        | 'USER_NOT_FOUND'
        | 'ALREADY_MEMBER'
        | 'INVITE_ALREADY_PENDING';
    }
> {
  const existing = await fetchJoinedClubBySlugOrId(db, params.slugOrId, params.inviterId);
  if (!isClubVisibleToViewer(existing)) {
    return { ok: false, code: 'NOT_FOUND' };
  }
  if (existing.viewer_role !== 'owner') {
    return { ok: false, code: 'FORBIDDEN' };
  }

  const normalizedHandle = params.targetHandle.trim().replace(/^@+/, '').toLowerCase();
  const targetUser = await db
    .prepare(
      `SELECT * FROM users
       WHERE LOWER(handle) = ? AND onboarded_at IS NOT NULL
       LIMIT 1`,
    )
    .bind(normalizedHandle)
    .first<UserRow>();

  if (!targetUser) {
    return { ok: false, code: 'USER_NOT_FOUND' };
  }

  const memberRow = await db
    .prepare('SELECT user_id FROM book_club_members WHERE club_id = ? AND user_id = ? LIMIT 1')
    .bind(existing.id, targetUser.id)
    .first<{ user_id: string }>();

  if (memberRow) {
    return { ok: false, code: 'ALREADY_MEMBER' };
  }

  const pendingRow = await db
    .prepare(
      `SELECT id FROM book_club_invites
       WHERE club_id = ? AND invitee_id = ? AND status = 'pending'
       LIMIT 1`,
    )
    .bind(existing.id, targetUser.id)
    .first<{ id: string }>();

  if (pendingRow) {
    return { ok: false, code: 'INVITE_ALREADY_PENDING' };
  }

  const now = params.now ?? new Date().toISOString();
  const inviteId = crypto.randomUUID();

  await db
    .prepare(
      `INSERT INTO book_club_invites (
         id, club_id, inviter_id, invitee_id, status, created_at, responded_at
       ) VALUES (?, ?, ?, ?, 'pending', ?, NULL)`,
    )
    .bind(inviteId, existing.id, params.inviterId, targetUser.id, now)
    .run();

  const invite = await fetchClubInviteById(db, inviteId, params.inviterId);
  return { ok: true, invite: invite! };
}

export async function listIncomingClubInvites(
  db: D1Database,
  userId: string,
): Promise<readonly BookClubInvite[]> {
  const result = await db
    .prepare(
      `SELECT i.*,
              inv.handle AS inviter_handle,
              inv.display_name AS inviter_display_name,
              inv.avatar_url AS inviter_avatar_url,
              ine.handle AS invitee_handle,
              ine.display_name AS invitee_display_name,
              ine.avatar_url AS invitee_avatar_url
       FROM book_club_invites i
       INNER JOIN book_clubs c ON c.id = i.club_id AND c.deleted_at IS NULL
       INNER JOIN users inv ON inv.id = i.inviter_id
       INNER JOIN users ine ON ine.id = i.invitee_id
       WHERE i.invitee_id = ? AND i.status = 'pending'
       ORDER BY i.created_at DESC`,
    )
    .bind(userId)
    .all<InviteJoinedRow>();

  if (result.results.length === 0) {
    return [];
  }

  const invites: BookClubInvite[] = [];
  for (const row of result.results) {
    const clubRow = await fetchJoinedClubBySlugOrId(db, row.club_id, userId);
    if (!clubRow) continue;
    invites.push({
      id: row.id,
      club: mapJoinedClubToSummary(clubRow),
      inviter: {
        id: row.inviter_id,
        handle: row.inviter_handle ?? '',
        displayName: row.inviter_display_name,
        avatarUrl: row.inviter_avatar_url,
      },
      invitee: {
        id: row.invitee_id,
        handle: row.invitee_handle ?? '',
        displayName: row.invitee_display_name,
        avatarUrl: row.invitee_avatar_url,
      },
      status: row.status,
      createdAt: row.created_at,
      respondedAt: row.responded_at,
    });
  }

  return invites;
}

export async function acceptClubInvite(
  db: D1Database,
  params: {
    readonly inviteId: string;
    readonly userId: string;
    readonly now?: string;
  },
): Promise<{ ok: true; club: BookClubDetail } | { ok: false; code: 'INVITE_NOT_FOUND' }> {
  const inviteRow = await db
    .prepare(
      `SELECT i.*
       FROM book_club_invites i
       INNER JOIN book_clubs c ON c.id = i.club_id AND c.deleted_at IS NULL
       WHERE i.id = ? AND i.invitee_id = ? AND i.status = 'pending'
       LIMIT 1`,
    )
    .bind(params.inviteId, params.userId)
    .first<BookClubInviteRow>();

  if (!inviteRow) {
    return { ok: false, code: 'INVITE_NOT_FOUND' };
  }

  const now = params.now ?? new Date().toISOString();
  await db.batch([
    db
      .prepare(
        `UPDATE book_club_invites
         SET status = 'accepted', responded_at = ?
         WHERE id = ? AND status = 'pending'`,
      )
      .bind(now, inviteRow.id),
    db
      .prepare(
        `INSERT INTO book_club_members (club_id, user_id, role, joined_at)
         VALUES (?, ?, 'member', ?)
         ON CONFLICT (club_id, user_id) DO NOTHING`,
      )
      .bind(inviteRow.club_id, params.userId, now),
  ]);

  const clubRow = await fetchJoinedClubBySlugOrId(db, inviteRow.club_id, params.userId);
  return { ok: true, club: mapJoinedClubToDetail(clubRow!) };
}

export async function declineClubInvite(
  db: D1Database,
  params: {
    readonly inviteId: string;
    readonly userId: string;
    readonly now?: string;
  },
): Promise<{ ok: true } | { ok: false; code: 'INVITE_NOT_FOUND' }> {
  const now = params.now ?? new Date().toISOString();
  const result = await db
    .prepare(
      `UPDATE book_club_invites
       SET status = 'declined', responded_at = ?
       WHERE id = ? AND invitee_id = ? AND status = 'pending'`,
    )
    .bind(now, params.inviteId, params.userId)
    .run();

  if (Number(result.meta.changes ?? 0) === 0) {
    return { ok: false, code: 'INVITE_NOT_FOUND' };
  }

  return { ok: true };
}

export async function rotateClubInviteLink(
  db: D1Database,
  params: {
    readonly slugOrId: string;
    readonly actorId: string;
    readonly now?: string;
  },
): Promise<
  | { ok: true; club: BookClubDetail }
  | { ok: false; code: 'NOT_FOUND' | 'FORBIDDEN' | 'NOT_PRIVATE_CLUB' }
> {
  const existing = await fetchJoinedClubBySlugOrId(db, params.slugOrId, params.actorId);
  if (!isClubVisibleToViewer(existing)) {
    return { ok: false, code: 'NOT_FOUND' };
  }
  if (existing.viewer_role !== 'owner') {
    return { ok: false, code: 'FORBIDDEN' };
  }
  if (existing.visibility !== 'private') {
    return { ok: false, code: 'NOT_PRIVATE_CLUB' };
  }

  const now = params.now ?? new Date().toISOString();
  const nextCode = generateInviteCode();

  await db
    .prepare(
      `UPDATE book_clubs
       SET invite_code = ?, updated_at = ?
       WHERE id = ?`,
    )
    .bind(nextCode, now, existing.id)
    .run();

  const updated = await fetchJoinedClubBySlugOrId(db, existing.id, params.actorId);
  return { ok: true, club: mapJoinedClubToDetail(updated!) };
}

export async function getClubInvitePreview(
  db: D1Database,
  params: {
    readonly inviteCode: string;
    readonly viewerId: string | null;
  },
): Promise<BookClubInvitePreview | null> {
  const row = await db
    .prepare(
      `${CLUB_JOIN_SELECT}
       WHERE c.invite_code = ? AND c.deleted_at IS NULL
       LIMIT 1`,
    )
    .bind(params.viewerId, params.inviteCode.trim())
    .first<JoinedClubRow>();

  if (!row) {
    return null;
  }

  return {
    inviteCode: row.invite_code ?? params.inviteCode.trim(),
    club: mapJoinedClubToSummary(row),
    isMember: row.viewer_role !== null,
  };
}

export async function joinClubByInviteCode(
  db: D1Database,
  params: {
    readonly inviteCode: string;
    readonly userId: string;
    readonly now?: string;
  },
): Promise<{ ok: true; club: BookClubDetail } | { ok: false; code: 'NOT_FOUND' }> {
  const row = await db
    .prepare(
      `SELECT id FROM book_clubs
       WHERE invite_code = ? AND deleted_at IS NULL
       LIMIT 1`,
    )
    .bind(params.inviteCode.trim())
    .first<{ id: string }>();

  if (!row) {
    return { ok: false, code: 'NOT_FOUND' };
  }

  const now = params.now ?? new Date().toISOString();
  await db.batch([
    db
      .prepare(
        `INSERT INTO book_club_members (club_id, user_id, role, joined_at)
         VALUES (?, ?, 'member', ?)
         ON CONFLICT (club_id, user_id) DO NOTHING`,
      )
      .bind(row.id, params.userId, now),
    db
      .prepare(
        `UPDATE book_club_invites
         SET status = 'accepted', responded_at = ?
         WHERE club_id = ? AND invitee_id = ? AND status = 'pending'`,
      )
      .bind(now, row.id, params.userId),
  ]);

  const clubRow = await fetchJoinedClubBySlugOrId(db, row.id, params.userId);
  return { ok: true, club: mapJoinedClubToDetail(clubRow!) };
}

export async function setClubActiveBook(
  db: D1Database,
  params: {
    readonly slugOrId: string;
    readonly actorId: string;
    readonly book: ClubBookSnapshot;
    readonly pacingNote: string | null;
    readonly targetFinishDate: string | null;
    readonly previousReadStatus?: SetActiveBookInput['previousReadStatus'];
    readonly now?: string;
  },
): Promise<
  | { ok: true; read: BookClubRead; club: BookClubDetail }
  | { ok: false; code: 'NOT_FOUND' | 'FORBIDDEN' }
> {
  const existing = await fetchJoinedClubBySlugOrId(db, params.slugOrId, params.actorId);
  if (!isClubVisibleToViewer(existing)) {
    return { ok: false, code: 'NOT_FOUND' };
  }
  if (existing.viewer_role !== 'owner') {
    return { ok: false, code: 'FORBIDDEN' };
  }

  const now = params.now ?? new Date().toISOString();
  const previousStatus = params.previousReadStatus ?? 'completed';
  const readId = crypto.randomUUID();
  const authorsJson = JSON.stringify(params.book.authors);

  await db.batch([
    db
      .prepare(
        `UPDATE book_club_reads
         SET status = ?, ended_at = ?
         WHERE club_id = ? AND status = 'active'`,
      )
      .bind(previousStatus, now, existing.id),
    db
      .prepare(
        `INSERT INTO book_club_reads (
           id, club_id, work_key, isbn13, title, authors_json, cover_url,
           published_year, page_count, pacing_note, target_finish_date,
           status, started_at, ended_at, set_by_user_id
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', ?, NULL, ?)`,
      )
      .bind(
        readId,
        existing.id,
        params.book.workKey,
        params.book.isbn13,
        params.book.title,
        authorsJson,
        params.book.coverUrl,
        params.book.publishedYear,
        params.book.pageCount,
        params.pacingNote,
        params.targetFinishDate,
        now,
        params.actorId,
      ),
    db
      .prepare(
        `UPDATE book_clubs
         SET active_read_id = ?, updated_at = ?
         WHERE id = ?`,
      )
      .bind(readId, now, existing.id),
  ]);

  const [readRow, updatedClub] = await Promise.all([
    db
      .prepare('SELECT * FROM book_club_reads WHERE id = ? LIMIT 1')
      .bind(readId)
      .first<BookClubReadRow>(),
    fetchJoinedClubBySlugOrId(db, existing.id, params.actorId),
  ]);

  return { ok: true, read: mapReadRow(readRow!), club: mapJoinedClubToDetail(updatedClub!) };
}

export async function updateClubActiveBook(
  db: D1Database,
  params: {
    readonly slugOrId: string;
    readonly actorId: string;
    readonly input: UpdateActiveBookInput;
    readonly now?: string;
  },
): Promise<
  | { ok: true; read: BookClubRead; club: BookClubDetail }
  | { ok: false; code: 'NOT_FOUND' | 'FORBIDDEN' | 'NO_ACTIVE_BOOK' }
> {
  const existing = await fetchJoinedClubBySlugOrId(db, params.slugOrId, params.actorId);
  if (!isClubVisibleToViewer(existing)) {
    return { ok: false, code: 'NOT_FOUND' };
  }
  if (existing.viewer_role !== 'owner') {
    return { ok: false, code: 'FORBIDDEN' };
  }
  if (!existing.active_read_id) {
    return { ok: false, code: 'NO_ACTIVE_BOOK' };
  }

  const activeRow = await db
    .prepare(`SELECT * FROM book_club_reads WHERE id = ? AND status = 'active' LIMIT 1`)
    .bind(existing.active_read_id)
    .first<BookClubReadRow>();

  if (!activeRow) {
    return { ok: false, code: 'NO_ACTIVE_BOOK' };
  }

  const now = params.now ?? new Date().toISOString();
  const nextPacingNote =
    params.input.pacingNote !== undefined ? params.input.pacingNote : activeRow.pacing_note;
  const nextTargetDate =
    params.input.targetFinishDate !== undefined
      ? params.input.targetFinishDate
      : activeRow.target_finish_date;

  await db.batch([
    db
      .prepare(
        `UPDATE book_club_reads
         SET pacing_note = ?, target_finish_date = ?
         WHERE id = ?`,
      )
      .bind(nextPacingNote, nextTargetDate, activeRow.id),
    db
      .prepare('UPDATE book_clubs SET updated_at = ? WHERE id = ?')
      .bind(now, existing.id),
  ]);

  const [updated, updatedClub] = await Promise.all([
    db
      .prepare('SELECT * FROM book_club_reads WHERE id = ? LIMIT 1')
      .bind(activeRow.id)
      .first<BookClubReadRow>(),
    fetchJoinedClubBySlugOrId(db, existing.id, params.actorId),
  ]);

  return { ok: true, read: mapReadRow(updated!), club: mapJoinedClubToDetail(updatedClub!) };
}

export async function clearClubActiveBook(
  db: D1Database,
  params: {
    readonly slugOrId: string;
    readonly actorId: string;
    readonly status?: 'completed' | 'archived';
    readonly now?: string;
  },
): Promise<
  | { ok: true; club: BookClubDetail }
  | { ok: false; code: 'NOT_FOUND' | 'FORBIDDEN' }
> {
  const existing = await fetchJoinedClubBySlugOrId(db, params.slugOrId, params.actorId);
  if (!isClubVisibleToViewer(existing)) {
    return { ok: false, code: 'NOT_FOUND' };
  }
  if (existing.viewer_role !== 'owner') {
    return { ok: false, code: 'FORBIDDEN' };
  }

  const now = params.now ?? new Date().toISOString();
  const endStatus = params.status ?? 'completed';

  await db.batch([
    db
      .prepare(
        `UPDATE book_club_reads
         SET status = ?, ended_at = ?
         WHERE club_id = ? AND status = 'active'`,
      )
      .bind(endStatus, now, existing.id),
    db
      .prepare(
        `UPDATE book_clubs
         SET active_read_id = NULL, updated_at = ?
         WHERE id = ?`,
      )
      .bind(now, existing.id),
  ]);

  const updatedClub = await fetchJoinedClubBySlugOrId(db, existing.id, params.actorId);
  return { ok: true, club: mapJoinedClubToDetail(updatedClub!) };
}

export async function listClubReads(
  db: D1Database,
  params: {
    readonly slugOrId: string;
    readonly viewerId: string | null;
  },
): Promise<{ ok: true; reads: readonly BookClubRead[] } | { ok: false; code: 'NOT_FOUND' }> {
  const existing = await fetchJoinedClubBySlugOrId(db, params.slugOrId, params.viewerId);
  if (!isClubVisibleToViewer(existing)) {
    return { ok: false, code: 'NOT_FOUND' };
  }

  const result = await db
    .prepare(
      `SELECT * FROM book_club_reads
       WHERE club_id = ?
       ORDER BY started_at DESC, id DESC`,
    )
    .bind(existing.id)
    .all<BookClubReadRow>();

  return { ok: true, reads: result.results.map(mapReadRow) };
}

type ClubPostJoinedRow = BookClubPostRow & {
  readonly author_handle: string | null;
  readonly author_display_name: string;
  readonly author_avatar_url: string | null;
  readonly reply_count: number;
  readonly r_id: string | null;
  readonly r_club_id: string | null;
  readonly r_work_key: string | null;
  readonly r_isbn13: string | null;
  readonly r_title: string | null;
  readonly r_authors_json: string | null;
  readonly r_cover_url: string | null;
  readonly r_published_year: number | null;
  readonly r_page_count: number | null;
  readonly r_pacing_note: string | null;
  readonly r_target_finish_date: string | null;
  readonly r_status: BookClubReadRow['status'] | null;
  readonly r_started_at: string | null;
  readonly r_ended_at: string | null;
  readonly r_set_by_user_id: string | null;
};

const CLUB_POST_SELECT = `
  SELECT p.*,
         u.handle AS author_handle,
         u.display_name AS author_display_name,
         u.avatar_url AS author_avatar_url,
         (SELECT COUNT(*) FROM book_club_post_replies rp WHERE rp.post_id = p.id AND rp.deleted_at IS NULL) AS reply_count,
         r.id AS r_id,
         r.club_id AS r_club_id,
         r.work_key AS r_work_key,
         r.isbn13 AS r_isbn13,
         r.title AS r_title,
         r.authors_json AS r_authors_json,
         r.cover_url AS r_cover_url,
         r.published_year AS r_published_year,
         r.page_count AS r_page_count,
         r.pacing_note AS r_pacing_note,
         r.target_finish_date AS r_target_finish_date,
         r.status AS r_status,
         r.started_at AS r_started_at,
         r.ended_at AS r_ended_at,
         r.set_by_user_id AS r_set_by_user_id
  FROM book_club_posts p
  INNER JOIN users u ON u.id = p.author_id
  LEFT JOIN book_club_reads r ON r.id = p.read_id
`;

function sortReactionSummaries(
  summaries: readonly PostReactionSummary[],
): PostReactionSummary[] {
  return [...summaries].sort((a, b) => {
    if (b.count !== a.count) return b.count - a.count;
    return REACTION_KINDS.indexOf(a.reaction) - REACTION_KINDS.indexOf(b.reaction);
  });
}

async function getReactionsForClubPost(
  db: D1Database,
  postId: string,
  viewerId: string | null,
): Promise<PostReactionSummary[]> {
  const result = await db
    .prepare(
      `SELECT reaction,
              COUNT(*) AS count,
              MAX(CASE WHEN user_id = ? THEN 1 ELSE 0 END) AS viewer_reacted
       FROM book_club_post_reactions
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

async function hydrateClubPostsReactions(
  db: D1Database,
  posts: BookClubPost[],
  viewerId: string | null,
): Promise<BookClubPost[]> {
  if (posts.length === 0) {
    return posts;
  }

  const postIds = posts.map((p) => p.id);
  const placeholders = postIds.map(() => '?').join(', ');

  const reactionsResult = await db
    .prepare(
      `SELECT post_id,
              reaction,
              COUNT(*) AS count,
              MAX(CASE WHEN user_id = ? THEN 1 ELSE 0 END) AS viewer_reacted
       FROM book_club_post_reactions
       WHERE post_id IN (${placeholders})
       GROUP BY post_id, reaction`,
    )
    .bind(viewerId ?? '', ...postIds)
    .all<{
      post_id: string;
      reaction: ReactionKind;
      count: number;
      viewer_reacted: number;
    }>();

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

  return posts.map((post) => ({
    ...post,
    reactions: sortReactionSummaries(reactionsByPost.get(post.id) ?? []),
  }));
}

function mapJoinedClubPost(row: ClubPostJoinedRow): BookClubPost {
  const read: BookClubRead | null =
    row.r_id !== null &&
    row.r_club_id !== null &&
    row.r_title !== null &&
    row.r_status !== null &&
    row.r_started_at !== null &&
    row.r_set_by_user_id !== null
      ? {
          id: row.r_id,
          clubId: row.r_club_id,
          workKey: row.r_work_key,
          isbn13: row.r_isbn13,
          title: row.r_title,
          authors: parseAuthorsJson(row.r_authors_json ?? '[]'),
          coverUrl: row.r_cover_url,
          publishedYear: row.r_published_year,
          pageCount: row.r_page_count,
          pacingNote: row.r_pacing_note,
          targetFinishDate: row.r_target_finish_date,
          status: row.r_status,
          startedAt: row.r_started_at,
          endedAt: row.r_ended_at,
          setByUserId: row.r_set_by_user_id,
        }
      : null;

  return {
    id: row.id,
    clubId: row.club_id,
    author: {
      id: row.author_id,
      handle: row.author_handle ?? '',
      displayName: row.author_display_name,
      avatarUrl: row.author_avatar_url,
    },
    read,
    body: row.body,
    containsSpoilers: row.contains_spoilers === 1,
    replyCount: Number(row.reply_count ?? 0),
    reactions: [],
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

async function fetchJoinedClubPostById(
  db: D1Database,
  postId: string,
  viewerId: string | null,
): Promise<BookClubPost | null> {
  const row = await db
    .prepare(
      `${CLUB_POST_SELECT}
       WHERE p.id = ? AND p.deleted_at IS NULL
       LIMIT 1`,
    )
    .bind(postId)
    .first<ClubPostJoinedRow>();
  if (!row) return null;
  const [hydrated] = await hydrateClubPostsReactions(db, [mapJoinedClubPost(row)], viewerId);
  return hydrated ?? null;
}

export async function listClubPosts(
  db: D1Database,
  params: {
    readonly slugOrId: string;
    readonly viewerId: string | null;
    readonly readId?: string | null;
    readonly cursor?: ClubCursor | null;
    readonly limit?: number;
  },
): Promise<{ ok: true; page: BookClubPostsPage } | { ok: false; code: 'NOT_FOUND' }> {
  const existing = await fetchJoinedClubBySlugOrId(db, params.slugOrId, params.viewerId);
  if (!isClubVisibleToViewer(existing)) {
    return { ok: false, code: 'NOT_FOUND' };
  }

  const limit = normalizeLimit(params.limit, 20, 50);
  const fetchLimit = limit + 1;

  const whereClauses: string[] = ['p.club_id = ?', 'p.deleted_at IS NULL'];
  const bindings: unknown[] = [existing.id];

  const readFilter = params.readId?.trim();
  if (readFilter === 'active') {
    if (!existing.active_read_id) {
      return { ok: true, page: { posts: [], nextCursor: null } };
    }
    whereClauses.push('p.read_id = ?');
    bindings.push(existing.active_read_id);
  } else if (readFilter && readFilter !== 'all') {
    whereClauses.push('p.read_id = ?');
    bindings.push(readFilter);
  }

  if (params.cursor) {
    whereClauses.push('(p.created_at < ? OR (p.created_at = ? AND p.id < ?))');
    bindings.push(params.cursor.timestamp, params.cursor.timestamp, params.cursor.id);
  }

  bindings.push(fetchLimit);

  const result = await db
    .prepare(
      `${CLUB_POST_SELECT}
       WHERE ${whereClauses.join(' AND ')}
       ORDER BY p.created_at DESC, p.id DESC
       LIMIT ?`,
    )
    .bind(...bindings)
    .all<ClubPostJoinedRow>();

  const rows = result.results;
  const hasMore = rows.length > limit;
  const pageRows = hasMore ? rows.slice(0, limit) : rows;
  const lastRow = pageRows[pageRows.length - 1];
  const posts = await hydrateClubPostsReactions(
    db,
    pageRows.map(mapJoinedClubPost),
    params.viewerId,
  );

  return {
    ok: true,
    page: {
      posts,
      nextCursor:
        hasMore && lastRow ? encodeClubCursor(lastRow.created_at, lastRow.id) : null,
    },
  };
}

export async function createClubPost(
  db: D1Database,
  params: {
    readonly slugOrId: string;
    readonly authorId: string;
    readonly input: CreateClubPostInput;
    readonly now?: string;
  },
): Promise<
  | { ok: true; post: BookClubPost }
  | { ok: false; code: 'NOT_FOUND' | 'MEMBERSHIP_REQUIRED' | 'INVALID_READ_ID' }
> {
  const existing = await fetchJoinedClubBySlugOrId(db, params.slugOrId, params.authorId);
  if (!isClubVisibleToViewer(existing)) {
    return { ok: false, code: 'NOT_FOUND' };
  }
  if (existing.viewer_role === null) {
    return { ok: false, code: 'MEMBERSHIP_REQUIRED' };
  }

  let targetReadId: string | null;
  if (params.input.readId === undefined) {
    targetReadId = existing.active_read_id;
  } else if (params.input.readId === null) {
    targetReadId = null;
  } else {
    const readRow = await db
      .prepare('SELECT id FROM book_club_reads WHERE id = ? AND club_id = ? LIMIT 1')
      .bind(params.input.readId, existing.id)
      .first<{ id: string }>();
    if (!readRow) {
      return { ok: false, code: 'INVALID_READ_ID' };
    }
    targetReadId = readRow.id;
  }

  const now = params.now ?? new Date().toISOString();
  const postId = crypto.randomUUID();
  const containsSpoilers = params.input.containsSpoilers ? 1 : 0;

  await db.batch([
    db
      .prepare(
        `INSERT INTO book_club_posts (
           id, club_id, author_id, read_id, body, contains_spoilers, created_at, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .bind(
        postId,
        existing.id,
        params.authorId,
        targetReadId,
        params.input.body,
        containsSpoilers,
        now,
        now,
      ),
    db
      .prepare('UPDATE book_clubs SET updated_at = ? WHERE id = ?')
      .bind(now, existing.id),
  ]);

  const created = await fetchJoinedClubPostById(db, postId, params.authorId);
  return { ok: true, post: created! };
}

export async function updateClubPost(
  db: D1Database,
  params: {
    readonly slugOrId: string;
    readonly postId: string;
    readonly actorId: string;
    readonly input: UpdateClubPostInput;
    readonly now?: string;
  },
): Promise<
  | { ok: true; post: BookClubPost }
  | { ok: false; code: 'NOT_FOUND' | 'POST_NOT_FOUND' | 'FORBIDDEN' }
> {
  const existing = await fetchJoinedClubBySlugOrId(db, params.slugOrId, params.actorId);
  if (!isClubVisibleToViewer(existing)) {
    return { ok: false, code: 'NOT_FOUND' };
  }

  const postRow = await db
    .prepare(
      `SELECT * FROM book_club_posts
       WHERE id = ? AND club_id = ? AND deleted_at IS NULL
       LIMIT 1`,
    )
    .bind(params.postId, existing.id)
    .first<BookClubPostRow>();

  if (!postRow) {
    return { ok: false, code: 'POST_NOT_FOUND' };
  }
  if (postRow.author_id !== params.actorId) {
    return { ok: false, code: 'FORBIDDEN' };
  }

  const now = params.now ?? new Date().toISOString();
  const nextBody = params.input.body ?? postRow.body;
  const nextSpoilers =
    params.input.containsSpoilers !== undefined
      ? params.input.containsSpoilers
        ? 1
        : 0
      : postRow.contains_spoilers;

  await db
    .prepare(
      `UPDATE book_club_posts
       SET body = ?, contains_spoilers = ?, updated_at = ?
       WHERE id = ?`,
    )
    .bind(nextBody, nextSpoilers, now, postRow.id)
    .run();

  const updated = await fetchJoinedClubPostById(db, postRow.id, params.actorId);
  return { ok: true, post: updated! };
}

export async function deleteClubPost(
  db: D1Database,
  params: {
    readonly slugOrId: string;
    readonly postId: string;
    readonly actorId: string;
    readonly now?: string;
  },
): Promise<{ ok: true } | { ok: false; code: 'NOT_FOUND' | 'POST_NOT_FOUND' | 'FORBIDDEN' }> {
  const existing = await fetchJoinedClubBySlugOrId(db, params.slugOrId, params.actorId);
  if (!isClubVisibleToViewer(existing)) {
    return { ok: false, code: 'NOT_FOUND' };
  }

  const postRow = await db
    .prepare(
      `SELECT * FROM book_club_posts
       WHERE id = ? AND club_id = ? AND deleted_at IS NULL
       LIMIT 1`,
    )
    .bind(params.postId, existing.id)
    .first<BookClubPostRow>();

  if (!postRow) {
    return { ok: false, code: 'POST_NOT_FOUND' };
  }
  if (postRow.author_id !== params.actorId && existing.viewer_role !== 'owner') {
    return { ok: false, code: 'FORBIDDEN' };
  }

  const now = params.now ?? new Date().toISOString();
  await db
    .prepare(
      `UPDATE book_club_posts
       SET deleted_at = ?, updated_at = ?
       WHERE id = ?`,
    )
    .bind(now, now, postRow.id)
    .run();

  return { ok: true };
}

type ClubReplyJoinedRow = BookClubPostReplyRow & {
  readonly author_handle: string | null;
  readonly author_display_name: string;
  readonly author_avatar_url: string | null;
  readonly like_count?: number;
  readonly viewer_liked?: number;
};

function mapJoinedClubReply(row: ClubReplyJoinedRow): BookClubPostReply {
  return {
    id: row.id,
    postId: row.post_id,
    author: {
      id: row.author_id,
      handle: row.author_handle ?? '',
      displayName: row.author_display_name,
      avatarUrl: row.author_avatar_url,
    },
    parentReplyId: row.parent_reply_id,
    body: row.body,
    likeCount: Number(row.like_count ?? 0),
    viewerLiked: Number(row.viewer_liked ?? 0) === 1,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export async function listClubPostReplies(
  db: D1Database,
  params: {
    readonly slugOrId: string;
    readonly postId: string;
    readonly viewerId: string | null;
  },
): Promise<
  | { ok: true; replies: readonly BookClubPostReply[] }
  | { ok: false; code: 'NOT_FOUND' | 'POST_NOT_FOUND' }
> {
  const existing = await fetchJoinedClubBySlugOrId(db, params.slugOrId, params.viewerId);
  if (!isClubVisibleToViewer(existing)) {
    return { ok: false, code: 'NOT_FOUND' };
  }

  const postRow = await db
    .prepare(
      `SELECT id FROM book_club_posts
       WHERE id = ? AND club_id = ? AND deleted_at IS NULL
       LIMIT 1`,
    )
    .bind(params.postId, existing.id)
    .first<{ id: string }>();

  if (!postRow) {
    return { ok: false, code: 'POST_NOT_FOUND' };
  }

  const result = await db
    .prepare(
      `SELECT rp.*,
              u.handle AS author_handle,
              u.display_name AS author_display_name,
              u.avatar_url AS author_avatar_url,
              COUNT(l.user_id) AS like_count,
              MAX(CASE WHEN l.user_id = ? THEN 1 ELSE 0 END) AS viewer_liked
       FROM book_club_post_replies rp
       INNER JOIN users u ON u.id = rp.author_id
       LEFT JOIN book_club_reply_likes l ON l.reply_id = rp.id
       WHERE rp.post_id = ? AND rp.deleted_at IS NULL
       GROUP BY rp.id
       ORDER BY rp.created_at ASC, rp.id ASC`,
    )
    .bind(params.viewerId ?? '', postRow.id)
    .all<ClubReplyJoinedRow>();

  return { ok: true, replies: result.results.map(mapJoinedClubReply) };
}

export async function createClubPostReply(
  db: D1Database,
  params: {
    readonly slugOrId: string;
    readonly postId: string;
    readonly authorId: string;
    readonly input: CreateClubReplyInput;
    readonly now?: string;
  },
): Promise<
  | { ok: true; reply: BookClubPostReply; replyCount: number }
  | {
      readonly ok: false;
      readonly code:
        | 'NOT_FOUND'
        | 'MEMBERSHIP_REQUIRED'
        | 'POST_NOT_FOUND'
        | 'INVALID_PARENT_REPLY';
    }
> {
  const existing = await fetchJoinedClubBySlugOrId(db, params.slugOrId, params.authorId);
  if (!isClubVisibleToViewer(existing)) {
    return { ok: false, code: 'NOT_FOUND' };
  }
  if (existing.viewer_role === null) {
    return { ok: false, code: 'MEMBERSHIP_REQUIRED' };
  }

  const postRow = await db
    .prepare(
      `SELECT id FROM book_club_posts
       WHERE id = ? AND club_id = ? AND deleted_at IS NULL
       LIMIT 1`,
    )
    .bind(params.postId, existing.id)
    .first<{ id: string }>();

  if (!postRow) {
    return { ok: false, code: 'POST_NOT_FOUND' };
  }

  const parentReplyId = params.input.parentReplyId?.trim() || null;
  if (parentReplyId !== null) {
    const parentRow = await db
      .prepare(
        `SELECT id FROM book_club_post_replies
         WHERE id = ? AND post_id = ? AND deleted_at IS NULL
         LIMIT 1`,
      )
      .bind(parentReplyId, postRow.id)
      .first<{ id: string }>();
    if (!parentRow) {
      return { ok: false, code: 'INVALID_PARENT_REPLY' };
    }
  }

  const now = params.now ?? new Date().toISOString();
  const replyId = crypto.randomUUID();

  await db
    .prepare(
      `INSERT INTO book_club_post_replies (
         id, post_id, author_id, parent_reply_id, body, created_at, updated_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?)`,
    )
    .bind(replyId, postRow.id, params.authorId, parentReplyId, params.input.body, now, now)
    .run();

  const [row, countRow] = await Promise.all([
    db
      .prepare(
        `SELECT rp.*,
                u.handle AS author_handle,
                u.display_name AS author_display_name,
                u.avatar_url AS author_avatar_url
         FROM book_club_post_replies rp
         INNER JOIN users u ON u.id = rp.author_id
         WHERE rp.id = ?
         LIMIT 1`,
      )
      .bind(replyId)
      .first<ClubReplyJoinedRow>(),
    db
      .prepare(
        `SELECT COUNT(*) AS cnt FROM book_club_post_replies
         WHERE post_id = ? AND deleted_at IS NULL`,
      )
      .bind(postRow.id)
      .first<{ cnt: number }>(),
  ]);

  return { ok: true, reply: mapJoinedClubReply(row!), replyCount: Number(countRow?.cnt ?? 0) };
}

export async function deleteClubPostReply(
  db: D1Database,
  params: {
    readonly slugOrId: string;
    readonly replyId: string;
    readonly actorId: string;
    readonly now?: string;
  },
): Promise<
  | { ok: true; replyCount: number }
  | { ok: false; code: 'NOT_FOUND' | 'REPLY_NOT_FOUND' | 'FORBIDDEN' }
> {
  const existing = await fetchJoinedClubBySlugOrId(db, params.slugOrId, params.actorId);
  if (!isClubVisibleToViewer(existing)) {
    return { ok: false, code: 'NOT_FOUND' };
  }

  const replyRow = await db
    .prepare(
      `SELECT rp.*
       FROM book_club_post_replies rp
       INNER JOIN book_club_posts p ON p.id = rp.post_id
       WHERE rp.id = ? AND p.club_id = ? AND rp.deleted_at IS NULL AND p.deleted_at IS NULL
       LIMIT 1`,
    )
    .bind(params.replyId, existing.id)
    .first<BookClubPostReplyRow>();

  if (!replyRow) {
    return { ok: false, code: 'REPLY_NOT_FOUND' };
  }
  if (replyRow.author_id !== params.actorId && existing.viewer_role !== 'owner') {
    return { ok: false, code: 'FORBIDDEN' };
  }

  const now = params.now ?? new Date().toISOString();
  await db
    .prepare(
      `UPDATE book_club_post_replies
       SET deleted_at = ?, updated_at = ?
       WHERE id = ?`,
    )
    .bind(now, now, replyRow.id)
    .run();

  const countRow = await db
    .prepare(
      `SELECT COUNT(*) AS cnt FROM book_club_post_replies
       WHERE post_id = ? AND deleted_at IS NULL`,
    )
    .bind(replyRow.post_id)
    .first<{ cnt: number }>();

  return { ok: true, replyCount: Number(countRow?.cnt ?? 0) };
}

export async function addClubPostReaction(
  db: D1Database,
  params: {
    readonly slugOrId: string;
    readonly postId: string;
    readonly userId: string;
    readonly reaction: ReactionKind;
    readonly now?: string;
  },
): Promise<
  | { ok: true; result: ClubPostReactionResult }
  | { ok: false; code: 'NOT_FOUND' | 'POST_NOT_FOUND' }
> {
  const existing = await fetchJoinedClubBySlugOrId(db, params.slugOrId, params.userId);
  if (!isClubVisibleToViewer(existing)) {
    return { ok: false, code: 'NOT_FOUND' };
  }

  const postRow = await db
    .prepare(
      `SELECT id FROM book_club_posts
       WHERE id = ? AND club_id = ? AND deleted_at IS NULL
       LIMIT 1`,
    )
    .bind(params.postId, existing.id)
    .first<{ id: string }>();

  if (!postRow) {
    return { ok: false, code: 'POST_NOT_FOUND' };
  }

  const now = params.now ?? new Date().toISOString();
  await db
    .prepare(
      `INSERT OR IGNORE INTO book_club_post_reactions (post_id, user_id, reaction, created_at)
       VALUES (?, ?, ?, ?)`,
    )
    .bind(postRow.id, params.userId, params.reaction, now)
    .run();

  const reactions = await getReactionsForClubPost(db, postRow.id, params.userId);
  return { ok: true, result: { postId: postRow.id, reactions } };
}

export async function removeClubPostReaction(
  db: D1Database,
  params: {
    readonly slugOrId: string;
    readonly postId: string;
    readonly userId: string;
    readonly reaction: ReactionKind;
  },
): Promise<
  | { ok: true; result: ClubPostReactionResult }
  | { ok: false; code: 'NOT_FOUND' | 'POST_NOT_FOUND' }
> {
  const existing = await fetchJoinedClubBySlugOrId(db, params.slugOrId, params.userId);
  if (!isClubVisibleToViewer(existing)) {
    return { ok: false, code: 'NOT_FOUND' };
  }

  const postRow = await db
    .prepare(
      `SELECT id FROM book_club_posts
       WHERE id = ? AND club_id = ? AND deleted_at IS NULL
       LIMIT 1`,
    )
    .bind(params.postId, existing.id)
    .first<{ id: string }>();

  if (!postRow) {
    return { ok: false, code: 'POST_NOT_FOUND' };
  }

  await db
    .prepare(
      `DELETE FROM book_club_post_reactions
       WHERE post_id = ? AND user_id = ? AND reaction = ?`,
    )
    .bind(postRow.id, params.userId, params.reaction)
    .run();

  const reactions = await getReactionsForClubPost(db, postRow.id, params.userId);
  return { ok: true, result: { postId: postRow.id, reactions } };
}

export async function likeClubReply(
  db: D1Database,
  params: {
    readonly slugOrId: string;
    readonly replyId: string;
    readonly userId: string;
    readonly now?: string;
  },
): Promise<
  | { ok: true; result: ClubReplyLikeResult }
  | { ok: false; code: 'NOT_FOUND' | 'REPLY_NOT_FOUND' }
> {
  const existing = await fetchJoinedClubBySlugOrId(db, params.slugOrId, params.userId);
  if (!isClubVisibleToViewer(existing)) {
    return { ok: false, code: 'NOT_FOUND' };
  }

  const replyRow = await db
    .prepare(
      `SELECT rp.id
       FROM book_club_post_replies rp
       INNER JOIN book_club_posts p ON p.id = rp.post_id
       WHERE rp.id = ? AND p.club_id = ? AND rp.deleted_at IS NULL AND p.deleted_at IS NULL
       LIMIT 1`,
    )
    .bind(params.replyId, existing.id)
    .first<{ id: string }>();

  if (!replyRow) {
    return { ok: false, code: 'REPLY_NOT_FOUND' };
  }

  const now = params.now ?? new Date().toISOString();
  await db
    .prepare(
      `INSERT OR IGNORE INTO book_club_reply_likes (reply_id, user_id, created_at)
       VALUES (?, ?, ?)`,
    )
    .bind(replyRow.id, params.userId, now)
    .run();

  const countRow = await db
    .prepare('SELECT COUNT(*) AS cnt FROM book_club_reply_likes WHERE reply_id = ?')
    .bind(replyRow.id)
    .first<{ cnt: number }>();

  return {
    ok: true,
    result: {
      replyId: replyRow.id,
      likeCount: Number(countRow?.cnt ?? 0),
      viewerLiked: true,
    },
  };
}

export async function unlikeClubReply(
  db: D1Database,
  params: {
    readonly slugOrId: string;
    readonly replyId: string;
    readonly userId: string;
  },
): Promise<
  | { ok: true; result: ClubReplyLikeResult }
  | { ok: false; code: 'NOT_FOUND' | 'REPLY_NOT_FOUND' }
> {
  const existing = await fetchJoinedClubBySlugOrId(db, params.slugOrId, params.userId);
  if (!isClubVisibleToViewer(existing)) {
    return { ok: false, code: 'NOT_FOUND' };
  }

  const replyRow = await db
    .prepare(
      `SELECT rp.id
       FROM book_club_post_replies rp
       INNER JOIN book_club_posts p ON p.id = rp.post_id
       WHERE rp.id = ? AND p.club_id = ? AND rp.deleted_at IS NULL AND p.deleted_at IS NULL
       LIMIT 1`,
    )
    .bind(params.replyId, existing.id)
    .first<{ id: string }>();

  if (!replyRow) {
    return { ok: false, code: 'REPLY_NOT_FOUND' };
  }

  await db
    .prepare('DELETE FROM book_club_reply_likes WHERE reply_id = ? AND user_id = ?')
    .bind(replyRow.id, params.userId)
    .run();

  const countRow = await db
    .prepare('SELECT COUNT(*) AS cnt FROM book_club_reply_likes WHERE reply_id = ?')
    .bind(replyRow.id)
    .first<{ cnt: number }>();

  return {
    ok: true,
    result: {
      replyId: replyRow.id,
      likeCount: Number(countRow?.cnt ?? 0),
      viewerLiked: false,
    },
  };
}
