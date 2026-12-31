import type { ValidationResult } from './auth';
import type { PostReactionSummary, ReactionKind } from './posts';

export const CLUB_VISIBILITIES = ['public', 'private'] as const;
export type ClubVisibility = (typeof CLUB_VISIBILITIES)[number];

export const CLUB_ROLES = ['owner', 'member'] as const;
export type ClubRole = (typeof CLUB_ROLES)[number];

export const CLUB_READ_STATUSES = ['active', 'completed', 'archived'] as const;
export type ClubReadStatus = (typeof CLUB_READ_STATUSES)[number];

export const CLUB_INVITE_STATUSES = ['pending', 'accepted', 'declined', 'revoked'] as const;
export type ClubInviteStatus = (typeof CLUB_INVITE_STATUSES)[number];

export const CLUB_NAME_MIN_LENGTH = 2;
export const CLUB_NAME_MAX_LENGTH = 60;
export const CLUB_DESCRIPTION_MAX_LENGTH = 300;
export const CLUB_PACING_NOTE_MAX_LENGTH = 160;
export const CLUB_POST_MAX_LENGTH = 2000;
export const CLUB_REPLY_MAX_LENGTH = 500;

const CLUB_SLUG_MIN_LENGTH = 2;
const CLUB_SLUG_MAX_LENGTH = 80;
const CLUB_SLUG_REGEX = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const RESERVED_CLUB_SLUGS: ReadonlySet<string> = new Set(['join']);
const TARGET_DATE_REGEX = /^(\d{4})-(\d{2})-(\d{2})$/;
const REPLY_SNIPPET_MAX_LENGTH = 60;

export interface ClubUserSummary {
  readonly id: string;
  readonly handle: string;
  readonly displayName: string;
  readonly avatarUrl: string | null;
}

export interface ClubBookSnapshot {
  readonly workKey: string | null;
  readonly isbn13: string | null;
  readonly title: string;
  readonly authors: readonly string[];
  readonly coverUrl: string | null;
  readonly publishedYear: number | null;
  readonly pageCount: number | null;
}

export interface BookClubRead extends ClubBookSnapshot {
  readonly id: string;
  readonly clubId: string;
  readonly pacingNote: string | null;
  readonly targetFinishDate: string | null;
  readonly status: ClubReadStatus;
  readonly startedAt: string;
  readonly endedAt: string | null;
  readonly setByUserId: string;
}

export interface BookClubSummary {
  readonly id: string;
  readonly slug: string;
  readonly name: string;
  readonly description: string;
  readonly visibility: ClubVisibility;
  readonly owner: ClubUserSummary;
  readonly activeRead: BookClubRead | null;
  readonly memberCount: number;
  readonly viewerRole: ClubRole | null;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface BookClubDetail extends BookClubSummary {
  readonly inviteCode: string | null;
  readonly pastReadCount: number;
}

export interface BookClubMember {
  readonly clubId: string;
  readonly user: ClubUserSummary;
  readonly role: ClubRole;
  readonly joinedAt: string;
}

export interface BookClubInvite {
  readonly id: string;
  readonly club: BookClubSummary;
  readonly inviter: ClubUserSummary;
  readonly invitee: ClubUserSummary;
  readonly status: ClubInviteStatus;
  readonly createdAt: string;
  readonly respondedAt: string | null;
}

export interface BookClubInvitePreview {
  readonly inviteCode: string;
  readonly club: BookClubSummary;
  readonly isMember: boolean;
}

export interface BookClubPost {
  readonly id: string;
  readonly clubId: string;
  readonly author: ClubUserSummary;
  readonly read: BookClubRead | null;
  readonly body: string;
  readonly containsSpoilers: boolean;
  readonly replyCount: number;
  readonly reactions: readonly PostReactionSummary[];
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface BookClubPostReply {
  readonly id: string;
  readonly postId: string;
  readonly author: ClubUserSummary;
  readonly parentReplyId: string | null;
  readonly body: string;
  readonly likeCount: number;
  readonly viewerLiked: boolean;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface ClubPostReactionResult {
  readonly postId: string;
  readonly reactions: readonly PostReactionSummary[];
}

export interface ClubReplyLikeResult {
  readonly replyId: string;
  readonly likeCount: number;
  readonly viewerLiked: boolean;
}

export type { ReactionKind };

export interface ClubReplyTarget {
  readonly id: string;
  readonly authorHandle: string;
  readonly authorDisplayName: string;
  readonly snippet: string;
}

export interface ClubReplyItem {
  readonly reply: BookClubPostReply;
  readonly replyTo: ClubReplyTarget | null;
}

export interface ClubReplyThread {
  readonly root: BookClubPostReply;
  readonly children: readonly ClubReplyItem[];
}

export interface BookClubHubSnapshot {
  readonly myClubs: readonly BookClubSummary[];
  readonly discoverClubs: readonly BookClubSummary[];
  readonly discoverNextCursor: string | null;
  readonly pendingInviteCount: number;
}

export interface BookClubPostsPage {
  readonly posts: readonly BookClubPost[];
  readonly nextCursor: string | null;
}

export interface CreateClubInput {
  readonly name: string;
  readonly description?: string;
  readonly visibility: ClubVisibility;
}

export interface UpdateClubInput {
  readonly name?: string;
  readonly description?: string;
  readonly visibility?: ClubVisibility;
}

export interface SetActiveBookInput {
  readonly book: ClubBookSnapshot;
  readonly pacingNote?: string | null;
  readonly targetFinishDate?: string | null;
  readonly previousReadStatus?: 'completed' | 'archived';
}

export interface UpdateActiveBookInput {
  readonly pacingNote?: string | null;
  readonly targetFinishDate?: string | null;
}

export interface CreateClubPostInput {
  readonly body: string;
  readonly containsSpoilers?: boolean;
  readonly readId?: string | null;
}

export interface UpdateClubPostInput {
  readonly body?: string;
  readonly containsSpoilers?: boolean;
}

export interface CreateClubReplyInput {
  readonly body: string;
  readonly parentReplyId?: string | null;
}

export function slugifyClubName(name: string): string {
  const normalized = name
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');

  if (normalized.length <= CLUB_SLUG_MAX_LENGTH) {
    return normalized;
  }

  return normalized.slice(0, CLUB_SLUG_MAX_LENGTH).replace(/-+$/g, '');
}

export function isValidClubSlug(slug: string): boolean {
  if (
    slug.length < CLUB_SLUG_MIN_LENGTH ||
    slug.length > CLUB_SLUG_MAX_LENGTH ||
    RESERVED_CLUB_SLUGS.has(slug)
  ) {
    return false;
  }
  return CLUB_SLUG_REGEX.test(slug);
}

export function validateClubName(raw: string): ValidationResult<string> {
  const trimmed = raw.trim();
  if (trimmed.length < CLUB_NAME_MIN_LENGTH) {
    return {
      ok: false,
      error: `Club name must be at least ${CLUB_NAME_MIN_LENGTH} characters.`,
    };
  }
  if (trimmed.length > CLUB_NAME_MAX_LENGTH) {
    return {
      ok: false,
      error: `Club name must be at most ${CLUB_NAME_MAX_LENGTH} characters.`,
    };
  }
  return { ok: true, value: trimmed };
}

export function validateClubDescription(
  raw: string | null | undefined,
): ValidationResult<string> {
  if (raw === null || raw === undefined) {
    return { ok: true, value: '' };
  }
  const trimmed = raw.trim();
  if (trimmed.length > CLUB_DESCRIPTION_MAX_LENGTH) {
    return {
      ok: false,
      error: `Description must be at most ${CLUB_DESCRIPTION_MAX_LENGTH} characters.`,
    };
  }
  return { ok: true, value: trimmed };
}

export function validatePacingNote(
  raw: string | null | undefined,
): ValidationResult<string | null> {
  if (raw === null || raw === undefined) {
    return { ok: true, value: null };
  }
  const trimmed = raw.trim();
  if (trimmed.length === 0) {
    return { ok: true, value: null };
  }
  if (trimmed.length > CLUB_PACING_NOTE_MAX_LENGTH) {
    return {
      ok: false,
      error: `Pacing note must be at most ${CLUB_PACING_NOTE_MAX_LENGTH} characters.`,
    };
  }
  return { ok: true, value: trimmed };
}

export function validateTargetFinishDate(
  raw: string | null | undefined,
): ValidationResult<string | null> {
  if (raw === null || raw === undefined) {
    return { ok: true, value: null };
  }
  const trimmed = raw.trim();
  if (trimmed.length === 0) {
    return { ok: true, value: null };
  }
  const match = TARGET_DATE_REGEX.exec(trimmed);
  if (!match) {
    return {
      ok: false,
      error: 'Target finish date must be in YYYY-MM-DD format.',
    };
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const date = new Date(Date.UTC(year, month - 1, day));
  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() + 1 !== month ||
    date.getUTCDate() !== day
  ) {
    return {
      ok: false,
      error: 'Target finish date must be a valid calendar date.',
    };
  }
  return { ok: true, value: trimmed };
}

export function validateClubPostBody(raw: string): ValidationResult<string> {
  const trimmed = raw.trim();
  if (trimmed.length === 0) {
    return {
      ok: false,
      error: 'Post body cannot be empty.',
    };
  }
  if (trimmed.length > CLUB_POST_MAX_LENGTH) {
    return {
      ok: false,
      error: `Post body must be at most ${CLUB_POST_MAX_LENGTH} characters.`,
    };
  }
  return { ok: true, value: trimmed };
}

export function validateClubReplyBody(raw: string): ValidationResult<string> {
  const trimmed = raw.trim();
  if (trimmed.length === 0) {
    return {
      ok: false,
      error: 'Reply cannot be empty.',
    };
  }
  if (trimmed.length > CLUB_REPLY_MAX_LENGTH) {
    return {
      ok: false,
      error: `Reply must be at most ${CLUB_REPLY_MAX_LENGTH} characters.`,
    };
  }
  return { ok: true, value: trimmed };
}

export function buildClubPath(slug: string): string {
  return `/clubs/${encodeURIComponent(slug.trim().toLowerCase())}`;
}

export function parseClubSlugFromPath(pathname: string): string | null {
  const match = /^\/clubs\/([^/]+)\/?$/.exec(pathname.trim());
  if (!match) {
    return null;
  }
  let decoded: string;
  try {
    decoded = decodeURIComponent(match[1]!);
  } catch {
    return null;
  }
  const normalized = decoded.trim().toLowerCase();
  if (!isValidClubSlug(normalized)) {
    return null;
  }
  return normalized;
}

export function buildClubInvitePath(inviteCode: string): string {
  return `/clubs/join/${encodeURIComponent(inviteCode.trim())}`;
}

export function parseClubInviteCodeFromPath(pathname: string): string | null {
  const match = /^\/clubs\/join\/([^/]+)\/?$/.exec(pathname.trim());
  if (!match) {
    return null;
  }
  let decoded: string;
  try {
    decoded = decodeURIComponent(match[1]!);
  } catch {
    return null;
  }
  const trimmed = decoded.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function truncateReplySnippet(body: string): string {
  const collapsed = body.trim().replace(/\s+/g, ' ');
  if (collapsed.length <= REPLY_SNIPPET_MAX_LENGTH) {
    return collapsed;
  }
  return `${collapsed.slice(0, REPLY_SNIPPET_MAX_LENGTH - 1).trimEnd()}…`;
}

function compareRepliesChronologically(
  a: BookClubPostReply,
  b: BookClubPostReply,
): number {
  if (a.createdAt !== b.createdAt) {
    return a.createdAt < b.createdAt ? -1 : 1;
  }
  if (a.id !== b.id) {
    return a.id < b.id ? -1 : 1;
  }
  return 0;
}

export function buildClubReplyThreads(
  replies: readonly BookClubPostReply[],
): readonly ClubReplyThread[] {
  const byId = new Map<string, BookClubPostReply>();
  for (const reply of replies) {
    byId.set(reply.id, reply);
  }

  const rootForId = new Map<string, string>();
  const resolveRootId = (reply: BookClubPostReply): string => {
    const cached = rootForId.get(reply.id);
    if (cached !== undefined) {
      return cached;
    }

    const visited = new Set<string>([reply.id]);
    let current = reply;
    while (current.parentReplyId !== null) {
      const parent = byId.get(current.parentReplyId);
      if (!parent || visited.has(parent.id)) {
        break;
      }
      visited.add(parent.id);
      current = parent;
    }

    rootForId.set(reply.id, current.id);
    return current.id;
  };

  const roots: BookClubPostReply[] = [];
  const childrenByRoot = new Map<string, BookClubPostReply[]>();

  for (const reply of replies) {
    const rootId = resolveRootId(reply);
    if (rootId === reply.id) {
      roots.push(reply);
    } else {
      const list = childrenByRoot.get(rootId);
      if (list) {
        list.push(reply);
      } else {
        childrenByRoot.set(rootId, [reply]);
      }
    }
  }

  roots.sort(compareRepliesChronologically);

  return roots.map((root) => {
    const rawChildren = childrenByRoot.get(root.id) ?? [];
    rawChildren.sort(compareRepliesChronologically);

    const children: ClubReplyItem[] = rawChildren.map((child) => {
      const parent =
        child.parentReplyId !== null ? byId.get(child.parentReplyId) : undefined;
      const replyTo: ClubReplyTarget | null = parent
        ? {
            id: parent.id,
            authorHandle: parent.author.handle,
            authorDisplayName: parent.author.displayName,
            snippet: truncateReplySnippet(parent.body),
          }
        : null;
      return {
        reply: child,
        replyTo,
      };
    });

    return {
      root,
      children,
    };
  });
}
