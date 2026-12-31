import type {
  ClubInviteStatus,
  ClubReadStatus,
  ClubRole,
  ClubVisibility,
} from '../../src/domain/bookClubs';

export const USER_VISIBILITIES = ['public', 'private'] as const;
export type UserVisibility = (typeof USER_VISIBILITIES)[number];

export const OAUTH_PROVIDERS = ['google'] as const;
export type OAuthProvider = (typeof OAUTH_PROVIDERS)[number];

export const FOLLOW_STATUSES = ['pending', 'accepted'] as const;
export type FollowStatus = (typeof FOLLOW_STATUSES)[number];

export const POST_TYPES = [
  'reading_progress',
  'book_started',
  'book_finished',
  'book_dnf',
  'book_added',
] as const;
export type PostType = (typeof POST_TYPES)[number];

export const POST_VISIBILITIES = ['inherit', 'followers', 'private'] as const;
export type PostVisibility = (typeof POST_VISIBILITIES)[number];

export const REACTION_KINDS = ['heart', 'fire', 'clap', 'mindblown', 'book'] as const;
export type ReactionKind = (typeof REACTION_KINDS)[number];

export const READING_STATUSES = ['unread', 'reading', 'read', 'dnf'] as const;
export type ReadingStatus = (typeof READING_STATUSES)[number];

export const READING_PROGRESS_UNITS = ['percentage', 'page'] as const;
export type ReadingProgressUnit = (typeof READING_PROGRESS_UNITS)[number];

export const CORE_SCHEMA_TABLES = [
  'users',
  'oauth_accounts',
  'sessions',
  'libraries',
  'book_cases',
  'shelves',
  'library_books',
  'follows',
  'posts',
  'post_reactions',
  'post_comments',
  'post_comment_likes',
  'catalog_books',
  'feedback_submissions',
  'book_clubs',
  'book_club_members',
  'book_club_invites',
  'book_club_reads',
  'book_club_posts',
  'book_club_post_replies',
  'book_club_post_reactions',
  'book_club_reply_likes',
] as const;
export type CoreSchemaTable = (typeof CORE_SCHEMA_TABLES)[number];

export type CatalogBookStatus = 'found' | 'not_found';
export type CatalogCoverStatus = 'stored' | 'missing' | 'pending';
export type CatalogBookSource =
  | 'open-library'
  | 'isbn-io'
  | 'google-books'
  | 'merged'
  | 'none';

export interface CatalogBookRow {
  readonly isbn13: string;
  readonly isbn10: string | null;
  readonly status: CatalogBookStatus;
  readonly title: string | null;
  readonly authors_json: string;
  readonly authors_text: string;
  readonly published_year: number | null;
  readonly page_count: number | null;
  readonly cover_r2_key: string | null;
  readonly cover_source_url: string | null;
  readonly cover_content_type: string | null;
  readonly cover_bytes: number | null;
  readonly cover_status: CatalogCoverStatus;
  readonly source: CatalogBookSource;
  readonly schema_version: number;
  readonly fetched_at: string;
  readonly expires_at: string;
  readonly updated_at: string;
}

export interface UserRow {
  readonly id: string;
  readonly handle: string | null;
  readonly display_name: string;
  readonly avatar_url: string | null;
  readonly bio: string;
  readonly visibility: UserVisibility;
  readonly is_bot: number;
  readonly onboarded_at: string | null;
  readonly created_at: string;
  readonly updated_at: string;
}

export interface OAuthAccountRow {
  readonly id: string;
  readonly user_id: string;
  readonly provider: OAuthProvider;
  readonly provider_subject: string;
  readonly email: string | null;
  readonly email_verified: number;
  readonly created_at: string;
}

export interface SessionRow {
  readonly token_hash: string;
  readonly user_id: string;
  readonly expires_at: string;
  readonly created_at: string;
  readonly last_seen_at: string;
  readonly user_agent: string | null;
}

export interface LibraryRow {
  readonly id: string;
  readonly owner_id: string;
  readonly name: string;
  readonly default_case_name: string | null;
  readonly revision: number;
  readonly created_at: string;
  readonly updated_at: string;
}

export interface BookCaseRow {
  readonly id: string;
  readonly library_id: string;
  readonly name: string;
  readonly sort_order: number;
  readonly updated_at: string;
  readonly deleted_at: string | null;
}

export interface PostCommentLikeRow {
  readonly comment_id: string;
  readonly user_id: string;
  readonly created_at: string;
}

export interface PostReactionRow {
  readonly post_id: string;
  readonly user_id: string;
  readonly reaction: ReactionKind;
  readonly created_at: string;
}

export interface PostCommentRow {
  readonly id: string;
  readonly post_id: string;
  readonly author_id: string;
  readonly parent_comment_id: string | null;
  readonly body: string;
  readonly created_at: string;
  readonly updated_at: string;
  readonly deleted_at: string | null;
}

export interface PostCommentLikeRow {
  readonly comment_id: string;
  readonly user_id: string;
  readonly created_at: string;
}

export interface ShelfRow {
  readonly id: string;
  readonly library_id: string;
  readonly case_id: string;
  readonly name: string;
  readonly sort_order: number;
  readonly updated_at: string;
  readonly deleted_at: string | null;
}

export interface PostCommentLikeRow {
  readonly comment_id: string;
  readonly user_id: string;
  readonly created_at: string;
}

export interface PostReactionRow {
  readonly post_id: string;
  readonly user_id: string;
  readonly reaction: ReactionKind;
  readonly created_at: string;
}

export interface PostCommentRow {
  readonly id: string;
  readonly post_id: string;
  readonly author_id: string;
  readonly parent_comment_id: string | null;
  readonly body: string;
  readonly created_at: string;
  readonly updated_at: string;
  readonly deleted_at: string | null;
}

export interface PostCommentLikeRow {
  readonly comment_id: string;
  readonly user_id: string;
  readonly created_at: string;
}

export interface LibraryBookRow {
  readonly id: string;
  readonly library_id: string;
  readonly isbn13: string | null;
  readonly isbn10: string | null;
  readonly title: string;
  readonly authors_json: string;
  readonly cover_url: string | null;
  readonly published_year: number | null;
  readonly page_count: number | null;
  readonly case_id: string | null;
  readonly shelf_id: string | null;
  readonly position: number | null;
  readonly reading_status: ReadingStatus;
  readonly reading_progress_unit: ReadingProgressUnit | null;
  readonly reading_progress_value: number | null;
  readonly reading_progress_total: number | null;
  readonly reading_started_at: string | null;
  readonly reading_finished_at: string | null;
  readonly reading_updated_at: string | null;
  readonly added_at: string;
  readonly updated_at: string;
  readonly deleted_at: string | null;
}

export interface PostCommentLikeRow {
  readonly comment_id: string;
  readonly user_id: string;
  readonly created_at: string;
}

export interface PostReactionRow {
  readonly post_id: string;
  readonly user_id: string;
  readonly reaction: ReactionKind;
  readonly created_at: string;
}

export interface PostCommentRow {
  readonly id: string;
  readonly post_id: string;
  readonly author_id: string;
  readonly parent_comment_id: string | null;
  readonly body: string;
  readonly created_at: string;
  readonly updated_at: string;
  readonly deleted_at: string | null;
}

export interface PostCommentLikeRow {
  readonly comment_id: string;
  readonly user_id: string;
  readonly created_at: string;
}

export interface FollowRow {
  readonly follower_id: string;
  readonly followee_id: string;
  readonly status: FollowStatus;
  readonly created_at: string;
  readonly responded_at: string | null;
}

export interface PostRow {
  readonly id: string;
  readonly author_id: string;
  readonly type: PostType;
  readonly library_id: string | null;
  readonly library_book_id: string | null;
  readonly book_snapshot_json: string;
  readonly payload_json: string;
  readonly note: string | null;
  readonly visibility: PostVisibility;
  readonly client_session_key: string | null;
  readonly created_at: string;
  readonly updated_at: string;
  readonly deleted_at: string | null;
}

export interface PostReactionRow {
  readonly post_id: string;
  readonly user_id: string;
  readonly reaction: ReactionKind;
  readonly created_at: string;
}

export interface PostCommentRow {
  readonly id: string;
  readonly post_id: string;
  readonly author_id: string;
  readonly parent_comment_id: string | null;
  readonly body: string;
  readonly created_at: string;
  readonly updated_at: string;
  readonly deleted_at: string | null;
}

export interface BookClubRow {
  readonly id: string;
  readonly slug: string;
  readonly name: string;
  readonly description: string;
  readonly visibility: ClubVisibility;
  readonly owner_id: string;
  readonly invite_code: string | null;
  readonly active_read_id: string | null;
  readonly created_at: string;
  readonly updated_at: string;
  readonly deleted_at: string | null;
}

export interface BookClubMemberRow {
  readonly club_id: string;
  readonly user_id: string;
  readonly role: ClubRole;
  readonly joined_at: string;
}

export interface BookClubInviteRow {
  readonly id: string;
  readonly club_id: string;
  readonly inviter_id: string;
  readonly invitee_id: string;
  readonly status: ClubInviteStatus;
  readonly created_at: string;
  readonly responded_at: string | null;
}

export interface BookClubReadRow {
  readonly id: string;
  readonly club_id: string;
  readonly work_key: string | null;
  readonly isbn13: string | null;
  readonly title: string;
  readonly authors_json: string;
  readonly cover_url: string | null;
  readonly published_year: number | null;
  readonly page_count: number | null;
  readonly pacing_note: string | null;
  readonly target_finish_date: string | null;
  readonly status: ClubReadStatus;
  readonly started_at: string;
  readonly ended_at: string | null;
  readonly set_by_user_id: string;
}

export interface BookClubPostRow {
  readonly id: string;
  readonly club_id: string;
  readonly author_id: string;
  readonly read_id: string | null;
  readonly body: string;
  readonly contains_spoilers: number;
  readonly created_at: string;
  readonly updated_at: string;
  readonly deleted_at: string | null;
}

export interface BookClubPostReplyRow {
  readonly id: string;
  readonly post_id: string;
  readonly author_id: string;
  readonly parent_reply_id: string | null;
  readonly body: string;
  readonly created_at: string;
  readonly updated_at: string;
  readonly deleted_at: string | null;
}

export interface BookClubPostReactionRow {
  readonly post_id: string;
  readonly user_id: string;
  readonly reaction: ReactionKind;
  readonly created_at: string;
}

export interface BookClubReplyLikeRow {
  readonly reply_id: string;
  readonly user_id: string;
  readonly created_at: string;
}

export interface PostCommentLikeRow {
  readonly comment_id: string;
  readonly user_id: string;
  readonly created_at: string;
}

export interface FeedbackSubmissionRow {
  readonly id: string;
  readonly user_id: string;
  readonly category: 'bug' | 'feature' | 'general';
  readonly summary: string;
  readonly message: string;
  readonly reply_email: string | null;
  readonly app_version: string | null;
  readonly build_id: string | null;
  readonly theme_id: string | null;
  readonly environment: 'preview' | 'production' | null;
  readonly user_agent: string | null;
  readonly created_at: string;
}
export interface DatabaseHealthResult {
  readonly ok: boolean;
  readonly latencyMs: number;
  readonly missingTables: readonly string[];
  readonly error?: string;
}
