import type {
  DiscoverUserSummary,
  FollowActionResult,
  FollowRequestsSnapshot,
  RemoteUserLibrary,
  UserProfileDetail,
  UserSummary,
} from '../domain/social';

export interface SocialPort {
  searchUsers(
    query: string,
    limit?: number,
    signal?: AbortSignal,
  ): Promise<readonly DiscoverUserSummary[]>;
  getProfile(handle: string, signal?: AbortSignal): Promise<UserProfileDetail>;
  getUserLibrary(
    handle: string,
    signal?: AbortSignal,
  ): Promise<RemoteUserLibrary>;
  followUser(handle: string): Promise<FollowActionResult>;
  unfollowUser(handle: string): Promise<FollowActionResult>;
  listFollowing(signal?: AbortSignal): Promise<readonly UserSummary[]>;
  listFollowers(signal?: AbortSignal): Promise<readonly UserSummary[]>;
  listFollowRequests(
    signal?: AbortSignal,
  ): Promise<FollowRequestsSnapshot>;
  acceptFollowRequest(followerId: string): Promise<void>;
  rejectFollowRequest(followerId: string): Promise<void>;
  removeFollower(followerId: string): Promise<void>;
}
