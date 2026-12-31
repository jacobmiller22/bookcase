import type {
  ActivityPost,
  CommentLikeMutationResult,
  CreateCommentInput,
  CreateCommentResult,
  CreatePostInput,
  CreatePostResult,
  DeleteCommentResult,
  FeedPage,
  PostComment,
  PostReactionSummary,
  ReactionKind,
  UpdatePostInput,
} from '../domain/posts';

export interface PostsPort {
  getFeed(
    cursor?: string | null,
    limit?: number,
    signal?: AbortSignal,
  ): Promise<FeedPage>;
  getUserPosts(
    handle: string,
    cursor?: string | null,
    limit?: number,
    signal?: AbortSignal,
  ): Promise<FeedPage>;
  createPost(input: CreatePostInput): Promise<CreatePostResult>;
  updatePost(postId: string, input: UpdatePostInput): Promise<ActivityPost>;
  deletePost(postId: string): Promise<void>;
  addReaction(
    postId: string,
    reaction: ReactionKind,
  ): Promise<readonly PostReactionSummary[]>;
  removeReaction(
    postId: string,
    reaction: ReactionKind,
  ): Promise<readonly PostReactionSummary[]>;
  listComments(
    postId: string,
    signal?: AbortSignal,
  ): Promise<readonly PostComment[]>;
  createComment(
    postId: string,
    input: CreateCommentInput,
  ): Promise<CreateCommentResult>;
  deleteComment(
    postId: string,
    commentId: string,
  ): Promise<DeleteCommentResult>;
  likeComment(
    postId: string,
    commentId: string,
  ): Promise<CommentLikeMutationResult>;
  unlikeComment(
    postId: string,
    commentId: string,
  ): Promise<CommentLikeMutationResult>;
}
