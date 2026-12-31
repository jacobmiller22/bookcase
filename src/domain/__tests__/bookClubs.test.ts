import { describe, expect, it } from 'vitest';
import {
  buildClubInvitePath,
  buildClubPath,
  buildClubReplyThreads,
  CLUB_DESCRIPTION_MAX_LENGTH,
  CLUB_INVITE_STATUSES,
  CLUB_NAME_MAX_LENGTH,
  CLUB_NAME_MIN_LENGTH,
  CLUB_PACING_NOTE_MAX_LENGTH,
  CLUB_POST_MAX_LENGTH,
  CLUB_READ_STATUSES,
  CLUB_REPLY_MAX_LENGTH,
  CLUB_ROLES,
  CLUB_VISIBILITIES,
  isValidClubSlug,
  parseClubInviteCodeFromPath,
  parseClubSlugFromPath,
  slugifyClubName,
  validateClubDescription,
  validateClubName,
  validateClubPostBody,
  validateClubReplyBody,
  validatePacingNote,
  validateTargetFinishDate,
  type BookClubPostReply,
  type ClubUserSummary,
} from '../bookClubs';

const alice: ClubUserSummary = {
  id: 'u1',
  handle: 'alice',
  displayName: 'Alice',
  avatarUrl: null,
};

const bob: ClubUserSummary = {
  id: 'u2',
  handle: 'bob',
  displayName: 'Bob',
  avatarUrl: null,
};

function makeReply(
  overrides: Partial<BookClubPostReply> & Pick<BookClubPostReply, 'id' | 'createdAt'>,
): BookClubPostReply {
  return {
    postId: 'post-1',
    author: alice,
    parentReplyId: null,
    body: `Reply ${overrides.id}`,
    likeCount: 0,
    viewerLiked: false,
    updatedAt: overrides.createdAt,
    ...overrides,
  };
}

describe('bookClubs domain constants', () => {
  it('exports expected enum tuples and length limits', () => {
    expect(CLUB_VISIBILITIES).toEqual(['public', 'private']);
    expect(CLUB_ROLES).toEqual(['owner', 'member']);
    expect(CLUB_READ_STATUSES).toEqual(['active', 'completed', 'archived']);
    expect(CLUB_INVITE_STATUSES).toEqual(['pending', 'accepted', 'declined', 'revoked']);
    expect(CLUB_NAME_MIN_LENGTH).toBe(2);
    expect(CLUB_NAME_MAX_LENGTH).toBe(60);
    expect(CLUB_DESCRIPTION_MAX_LENGTH).toBe(300);
    expect(CLUB_PACING_NOTE_MAX_LENGTH).toBe(160);
    expect(CLUB_POST_MAX_LENGTH).toBe(2000);
    expect(CLUB_REPLY_MAX_LENGTH).toBe(500);
  });
});

describe('slugifyClubName & isValidClubSlug', () => {
  it('slugifies names with accents, punctuation, and whitespace', () => {
    expect(slugifyClubName('Sci-Fi & Fantasy Readers!')).toBe('sci-fi-fantasy-readers');
    expect(slugifyClubName('  Café   Lit 2026  ')).toBe('cafe-lit-2026');
    expect(slugifyClubName('---')).toBe('');
  });

  it('truncates overly long slugs cleanly without trailing hyphens', () => {
    const longName = `${'word-'.repeat(20)}end`;
    const slug = slugifyClubName(longName);
    expect(slug.length).toBeLessThanOrEqual(80);
    expect(slug.endsWith('-')).toBe(false);
    expect(isValidClubSlug(slug)).toBe(true);
  });

  it('validates club slugs and rejects reserved or malformed slugs', () => {
    expect(isValidClubSlug('sci-fi-readers')).toBe(true);
    expect(isValidClubSlug('ab')).toBe(true);
    expect(isValidClubSlug('a')).toBe(false);
    expect(isValidClubSlug('join')).toBe(false);
    expect(isValidClubSlug('-leading')).toBe(false);
    expect(isValidClubSlug('trailing-')).toBe(false);
    expect(isValidClubSlug('double--hyphen')).toBe(false);
    expect(isValidClubSlug('UpperCase')).toBe(false);
    expect(isValidClubSlug('a'.repeat(81))).toBe(false);
  });
});

describe('validation helpers', () => {
  it('validates club name', () => {
    expect(validateClubName('  Bookworms  ')).toEqual({ ok: true, value: 'Bookworms' });
    expect(validateClubName('A')).toEqual({
      ok: false,
      error: `Club name must be at least ${CLUB_NAME_MIN_LENGTH} characters.`,
    });
    expect(validateClubName('x'.repeat(CLUB_NAME_MAX_LENGTH + 1))).toEqual({
      ok: false,
      error: `Club name must be at most ${CLUB_NAME_MAX_LENGTH} characters.`,
    });
  });

  it('validates club description', () => {
    expect(validateClubDescription(undefined)).toEqual({ ok: true, value: '' });
    expect(validateClubDescription(null)).toEqual({ ok: true, value: '' });
    expect(validateClubDescription('  Weekly reads  ')).toEqual({
      ok: true,
      value: 'Weekly reads',
    });
    expect(validateClubDescription('x'.repeat(CLUB_DESCRIPTION_MAX_LENGTH + 1))).toEqual({
      ok: false,
      error: `Description must be at most ${CLUB_DESCRIPTION_MAX_LENGTH} characters.`,
    });
  });

  it('validates pacing note', () => {
    expect(validatePacingNote(undefined)).toEqual({ ok: true, value: null });
    expect(validatePacingNote('   ')).toEqual({ ok: true, value: null });
    expect(validatePacingNote(' Chapters 1-5 by Friday ')).toEqual({
      ok: true,
      value: 'Chapters 1-5 by Friday',
    });
    expect(validatePacingNote('x'.repeat(CLUB_PACING_NOTE_MAX_LENGTH + 1))).toEqual({
      ok: false,
      error: `Pacing note must be at most ${CLUB_PACING_NOTE_MAX_LENGTH} characters.`,
    });
  });

  it('validates target finish date', () => {
    expect(validateTargetFinishDate(null)).toEqual({ ok: true, value: null });
    expect(validateTargetFinishDate('')).toEqual({ ok: true, value: null });
    expect(validateTargetFinishDate(' 2026-05-15 ')).toEqual({
      ok: true,
      value: '2026-05-15',
    });
    expect(validateTargetFinishDate('2024-02-29')).toEqual({
      ok: true,
      value: '2024-02-29',
    });
    expect(validateTargetFinishDate('2026-02-29')).toEqual({
      ok: false,
      error: 'Target finish date must be a valid calendar date.',
    });
    expect(validateTargetFinishDate('2026-13-01')).toEqual({
      ok: false,
      error: 'Target finish date must be a valid calendar date.',
    });
    expect(validateTargetFinishDate('05/15/2026')).toEqual({
      ok: false,
      error: 'Target finish date must be in YYYY-MM-DD format.',
    });
  });

  it('validates club post body', () => {
    expect(validateClubPostBody('  Thoughts on chapter 3  ')).toEqual({
      ok: true,
      value: 'Thoughts on chapter 3',
    });
    expect(validateClubPostBody('   ')).toEqual({
      ok: false,
      error: 'Post body cannot be empty.',
    });
    expect(validateClubPostBody('x'.repeat(CLUB_POST_MAX_LENGTH + 1))).toEqual({
      ok: false,
      error: `Post body must be at most ${CLUB_POST_MAX_LENGTH} characters.`,
    });
  });

  it('validates club reply body', () => {
    expect(validateClubReplyBody('  Agreed!  ')).toEqual({
      ok: true,
      value: 'Agreed!',
    });
    expect(validateClubReplyBody('')).toEqual({
      ok: false,
      error: 'Reply cannot be empty.',
    });
    expect(validateClubReplyBody('x'.repeat(CLUB_REPLY_MAX_LENGTH + 1))).toEqual({
      ok: false,
      error: `Reply must be at most ${CLUB_REPLY_MAX_LENGTH} characters.`,
    });
  });
});

describe('club route path helpers', () => {
  it('builds and parses club paths', () => {
    expect(buildClubPath('sci-fi-club')).toBe('/clubs/sci-fi-club');
    expect(parseClubSlugFromPath('/clubs/sci-fi-club')).toBe('sci-fi-club');
    expect(parseClubSlugFromPath('/clubs/Sci-Fi-Club/')).toBe('sci-fi-club');
    expect(parseClubSlugFromPath('/clubs/join')).toBeNull();
    expect(parseClubSlugFromPath('/clubs/join/abc123')).toBeNull();
    expect(parseClubSlugFromPath('/clubs/%E0%A4%A')).toBeNull();
    expect(parseClubSlugFromPath('/u/alice')).toBeNull();
  });

  it('builds and parses club invite paths', () => {
    expect(buildClubInvitePath('inv-123')).toBe('/clubs/join/inv-123');
    expect(parseClubInviteCodeFromPath('/clubs/join/inv-123')).toBe('inv-123');
    expect(parseClubInviteCodeFromPath('/clubs/join/inv-123/')).toBe('inv-123');
    expect(parseClubInviteCodeFromPath('/clubs/join/')).toBeNull();
    expect(parseClubInviteCodeFromPath('/clubs/join/%E0%A4%A')).toBeNull();
    expect(parseClubInviteCodeFromPath('/clubs/sci-fi')).toBeNull();
  });
});

describe('buildClubReplyThreads', () => {
  it('groups root replies and nested replies chronologically with truncated replyTo snippets', () => {
    const longBody =
      'This is a very long parent reply that definitely exceeds sixty characters in length when collapsed.';
    const r2 = makeReply({
      id: 'r2',
      createdAt: '2026-01-01T10:02:00Z',
      author: bob,
      body: 'Second root',
    });
    const r1 = makeReply({
      id: 'r1',
      createdAt: '2026-01-01T10:00:00Z',
      author: alice,
      body: longBody,
    });
    const r1b = makeReply({
      id: 'r1b',
      parentReplyId: 'r1a',
      createdAt: '2026-01-01T10:03:00Z',
      author: alice,
      body: 'Nested reply to r1a',
    });
    const r1a = makeReply({
      id: 'r1a',
      parentReplyId: 'r1',
      createdAt: '2026-01-01T10:01:00Z',
      author: bob,
      body: 'Reply to r1',
    });

    const threads = buildClubReplyThreads([r2, r1b, r1a, r1]);
    expect(threads).toHaveLength(2);
    expect(threads[0]!.root.id).toBe('r1');
    expect(threads[0]!.children.map((c) => c.reply.id)).toEqual(['r1a', 'r1b']);

    const firstChildTarget = threads[0]!.children[0]!.replyTo!;
    expect(firstChildTarget.id).toBe('r1');
    expect(firstChildTarget.authorHandle).toBe('alice');
    expect(firstChildTarget.authorDisplayName).toBe('Alice');
    expect(firstChildTarget.snippet.length).toBeLessThanOrEqual(60);
    expect(firstChildTarget.snippet.endsWith('…')).toBe(true);

    const secondChildTarget = threads[0]!.children[1]!.replyTo!;
    expect(secondChildTarget.id).toBe('r1a');
    expect(secondChildTarget.authorHandle).toBe('bob');
    expect(secondChildTarget.snippet).toBe('Reply to r1');

    expect(threads[1]!.root.id).toBe('r2');
    expect(threads[1]!.children).toEqual([]);
  });

  it('handles orphaned replies without dropping them or looping on cycles', () => {
    const orphan = makeReply({
      id: 'orphan',
      parentReplyId: 'missing-parent',
      createdAt: '2026-01-01T10:00:00Z',
      body: 'Orphaned reply',
    });
    const threads = buildClubReplyThreads([orphan]);
    expect(threads).toHaveLength(1);
    expect(threads[0]!.root.id).toBe('orphan');
    expect(threads[0]!.children).toEqual([]);
  });
});
