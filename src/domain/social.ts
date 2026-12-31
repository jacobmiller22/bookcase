import { HANDLE_REGEX, normalizeHandle, type UserVisibility } from './auth';
import type { Library, ReadingStats } from './models';

export const FOLLOW_RELATIONSHIPS = ['self', 'following', 'pending', 'none'] as const;
export type FollowRelationship = (typeof FOLLOW_RELATIONSHIPS)[number];

export interface UserSummary {
  readonly id: string;
  readonly handle: string;
  readonly displayName: string;
  readonly avatarUrl: string | null;
  readonly bio: string;
  readonly visibility: UserVisibility;
  readonly relationship: FollowRelationship;
  readonly followsViewer: boolean;
}

export interface DiscoverUserSummary extends UserSummary {
  readonly bookCount: number | null;
  readonly commonBookCount: number | null;
  readonly currentlyReadingTitle: string | null;
}

export interface UserProfileDetail extends UserSummary {
  readonly followerCount: number;
  readonly followingCount: number;
  readonly bookCount: number | null;
  readonly canViewLibrary: boolean;
}

export interface FollowRequestItem {
  readonly follower: UserSummary;
  readonly createdAt: string;
}

export interface OutgoingFollowRequestItem {
  readonly followee: UserSummary;
  readonly createdAt: string;
}

export interface FollowRequestsSnapshot {
  readonly incoming: readonly FollowRequestItem[];
  readonly outgoing: readonly OutgoingFollowRequestItem[];
}

export interface FollowActionResult {
  readonly handle: string;
  readonly relationship: FollowRelationship;
}

export interface RemoteUserLibrary {
  readonly owner: UserProfileDetail;
  readonly library: Library | null;
  readonly readingStats: ReadingStats;
}

export function parseProfileHandleFromPath(pathname: string): string | null {
  const match = /^\/u\/([^/]+)\/?$/.exec(pathname.trim());
  if (!match) {
    return null;
  }
  let decoded: string;
  try {
    decoded = decodeURIComponent(match[1]!);
  } catch {
    return null;
  }
  const normalized = normalizeHandle(decoded);
  if (!HANDLE_REGEX.test(normalized)) {
    return null;
  }
  return normalized;
}

export function buildProfilePath(handle: string): string {
  return `/u/${normalizeHandle(handle)}`;
}
