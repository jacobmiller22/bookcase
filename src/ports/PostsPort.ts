import type {
  ActivityPost,
  CreatePostInput,
  CreatePostResult,
  FeedPage,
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
}
