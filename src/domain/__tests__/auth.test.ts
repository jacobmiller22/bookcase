import { describe, expect, it } from 'vitest';
import {
  BIO_MAX_LENGTH,
  DISPLAY_NAME_MAX_LENGTH,
  HANDLE_MAX_LENGTH,
  isUserVisibility,
  normalizeHandle,
  RESERVED_HANDLES,
  validateBio,
  validateDisplayName,
  validateHandle,
} from '../auth';

describe('domain/auth', () => {
  describe('normalizeHandle', () => {
    it('trims whitespace, strips leading @, and lowercases', () => {
      expect(normalizeHandle('  @Alice_Reader  ')).toBe('alice_reader');
      expect(normalizeHandle('@@Bob123')).toBe('bob123');
      expect(normalizeHandle('charlie')).toBe('charlie');
    });
  });

  describe('validateHandle', () => {
    it('accepts valid handles of 3..24 lowercase alphanumeric or underscore chars', () => {
      expect(validateHandle('abc')).toEqual({ ok: true, value: 'abc' });
      expect(validateHandle('@Alice_99')).toEqual({ ok: true, value: 'alice_99' });
      expect(validateHandle('a'.repeat(HANDLE_MAX_LENGTH))).toEqual({
        ok: true,
        value: 'a'.repeat(HANDLE_MAX_LENGTH),
      });
    });

    it('rejects too-short, too-long, invalid chars, and reserved handles', () => {
      expect(validateHandle('ab').ok).toBe(false);
      expect(validateHandle('a'.repeat(HANDLE_MAX_LENGTH + 1)).ok).toBe(false);
      expect(validateHandle('alice-reader').ok).toBe(false);
      expect(validateHandle('alice.reader').ok).toBe(false);
      expect(validateHandle('alice reader').ok).toBe(false);

      for (const reserved of ['admin', 'api', 'me', 'settings', 'Bookcase']) {
        const result = validateHandle(reserved);
        expect(result.ok).toBe(false);
      }
      expect(RESERVED_HANDLES.has('admin')).toBe(true);
    });
  });

  describe('validateDisplayName', () => {
    it('trims and accepts 1..50 characters', () => {
      expect(validateDisplayName('  Alice  ')).toEqual({ ok: true, value: 'Alice' });
      expect(validateDisplayName('A'.repeat(DISPLAY_NAME_MAX_LENGTH))).toEqual({
        ok: true,
        value: 'A'.repeat(DISPLAY_NAME_MAX_LENGTH),
      });
    });

    it('rejects empty or >50 characters', () => {
      expect(validateDisplayName('   ').ok).toBe(false);
      expect(validateDisplayName('A'.repeat(DISPLAY_NAME_MAX_LENGTH + 1)).ok).toBe(false);
    });
  });

  describe('validateBio', () => {
    it('accepts empty and up to 160 characters', () => {
      expect(validateBio('   ')).toEqual({ ok: true, value: '' });
      expect(validateBio('  Sci-fi & history reader  ')).toEqual({
        ok: true,
        value: 'Sci-fi & history reader',
      });
      expect(validateBio('B'.repeat(BIO_MAX_LENGTH)).ok).toBe(true);
    });

    it('rejects bios longer than 160 characters', () => {
      expect(validateBio('B'.repeat(BIO_MAX_LENGTH + 1)).ok).toBe(false);
    });
  });

  describe('isUserVisibility', () => {
    it('narrows only public and private', () => {
      expect(isUserVisibility('public')).toBe(true);
      expect(isUserVisibility('private')).toBe(true);
      expect(isUserVisibility('friends')).toBe(false);
      expect(isUserVisibility(null)).toBe(false);
      expect(isUserVisibility(undefined)).toBe(false);
    });
  });
});
