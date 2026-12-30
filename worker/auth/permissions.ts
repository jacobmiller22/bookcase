import type { UserVisibility } from '../../src/domain/auth';
import type { FollowStatus } from '../db/types';

export interface CanViewUserContentParams {
  readonly viewerId: string | null;
  readonly targetUserId: string;
  readonly targetVisibility: UserVisibility;
  readonly followStatus: FollowStatus | 'none';
}

export function canViewUserContent(params: CanViewUserContentParams): boolean {
  if (params.viewerId !== null && params.viewerId === params.targetUserId) {
    return true;
  }
  if (params.targetVisibility === 'public') {
    return true;
  }
  return params.followStatus === 'accepted';
}
