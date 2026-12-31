import type {
  BookClubDetail,
  BookClubHubSnapshot,
  BookClubInvite,
  BookClubInvitePreview,
  BookClubMember,
  BookClubPost,
  BookClubPostReply,
  BookClubPostsPage,
  BookClubRead,
  ClubPostReactionResult,
  ClubReplyLikeResult,
  CreateClubInput,
  CreateClubPostInput,
  CreateClubReplyInput,
  ReactionKind,
  SetActiveBookInput,
  UpdateActiveBookInput,
  UpdateClubInput,
  UpdateClubPostInput,
} from '../domain/bookClubs';

export interface BookClubsPort {
  getHub(
    cursor?: string | null,
    limit?: number,
    signal?: AbortSignal,
  ): Promise<BookClubHubSnapshot>;
  createClub(input: CreateClubInput): Promise<BookClubDetail>;
  getClub(slug: string, signal?: AbortSignal): Promise<BookClubDetail>;
  updateClub(clubId: string, input: UpdateClubInput): Promise<BookClubDetail>;
  deleteClub(clubId: string): Promise<void>;
  joinPublicClub(clubId: string): Promise<BookClubDetail>;
  leaveClub(clubId: string): Promise<void>;
  listMembers(
    clubId: string,
    signal?: AbortSignal,
  ): Promise<readonly BookClubMember[]>;
  removeMember(clubId: string, userId: string): Promise<void>;
  listIncomingInvites(
    signal?: AbortSignal,
  ): Promise<readonly BookClubInvite[]>;
  inviteUserByHandle(clubId: string, handle: string): Promise<BookClubInvite>;
  acceptInvite(inviteId: string): Promise<BookClubDetail>;
  declineInvite(inviteId: string): Promise<void>;
  rotateInviteLink(clubId: string): Promise<BookClubDetail>;
  getInvitePreview(
    inviteCode: string,
    signal?: AbortSignal,
  ): Promise<BookClubInvitePreview>;
  joinByInviteCode(inviteCode: string): Promise<BookClubDetail>;
  setActiveBook(
    clubId: string,
    input: SetActiveBookInput,
  ): Promise<BookClubRead>;
  updateActiveBook(
    clubId: string,
    input: UpdateActiveBookInput,
  ): Promise<BookClubRead>;
  clearActiveBook(
    clubId: string,
    status?: 'completed' | 'archived',
  ): Promise<void>;
  listReads(
    clubId: string,
    signal?: AbortSignal,
  ): Promise<readonly BookClubRead[]>;
  listPosts(
    clubId: string,
    options?: {
      readonly readId?: string | null;
      readonly cursor?: string | null;
      readonly limit?: number;
    },
    signal?: AbortSignal,
  ): Promise<BookClubPostsPage>;
  createPost(
    clubId: string,
    input: CreateClubPostInput,
  ): Promise<BookClubPost>;
  updatePost(
    clubId: string,
    postId: string,
    input: UpdateClubPostInput,
  ): Promise<BookClubPost>;
  deletePost(clubId: string, postId: string): Promise<void>;
  listReplies(
    clubId: string,
    postId: string,
    signal?: AbortSignal,
  ): Promise<readonly BookClubPostReply[]>;
  createReply(
    clubId: string,
    postId: string,
    input: CreateClubReplyInput,
  ): Promise<BookClubPostReply>;
  deleteReply(clubId: string, postId: string, replyId: string): Promise<void>;
  addPostReaction(
    slug: string,
    postId: string,
    reaction: ReactionKind,
  ): Promise<ClubPostReactionResult>;
  removePostReaction(
    slug: string,
    postId: string,
    reaction: ReactionKind,
  ): Promise<ClubPostReactionResult>;
  likeReply(slug: string, replyId: string): Promise<ClubReplyLikeResult>;
  unlikeReply(slug: string, replyId: string): Promise<ClubReplyLikeResult>;
}
