import { describe, expect, it } from 'vitest';
import { InvalidIsbnError } from '../errors';
import {
  isbn10ToIsbn13,
  isValidIsbn10,
  isValidIsbn13,
  normalizeIsbn,
  stripIsbnFormatting,
} from '../isbn';

describe('isbn domain helpers', () => {
  it('strips hyphens, spaces, and uppercases x', () => {
    expect(stripIsbnFormatting(' 0-306-40615-x ')).toBe('030640615X');
    expect(stripIsbnFormatting('978-0-14-028333-4')).toBe('9780140283334');
  });

  it('validates ISBN-13 checksums', () => {
    expect(isValidIsbn13('9780140283334')).toBe(true);
    expect(isValidIsbn13('9780306406157')).toBe(true);
    expect(isValidIsbn13('9780140283335')).toBe(false);
    expect(isValidIsbn13('978014028333')).toBe(false);
    expect(isValidIsbn13('978014028333X')).toBe(false);
  });

  it('validates ISBN-10 checksums including X check digit', () => {
    expect(isValidIsbn10('0306406152')).toBe(true);
    expect(isValidIsbn10('043942089X')).toBe(true);
    expect(isValidIsbn10('0306406153')).toBe(false);
    expect(isValidIsbn10('030640615')).toBe(false);
  });

  it('converts valid ISBN-10 to ISBN-13 and throws on invalid input', () => {
    expect(isbn10ToIsbn13('0-306-40615-2')).toBe('9780306406157');
    expect(isbn10ToIsbn13('043942089x')).toBe('9780439420891');
    expect(() => isbn10ToIsbn13('1234567890')).toThrow(InvalidIsbnError);
  });

  it('normalizes ISBN-13, ISBN-10, and rejects invalid strings', () => {
    expect(normalizeIsbn('978-0-14-028333-4')).toEqual({
      isbn13: '9780140283334',
      isbn10: null,
    });
    expect(normalizeIsbn('0-306-40615-2')).toEqual({
      isbn13: '9780306406157',
      isbn10: '0306406152',
    });
    expect(normalizeIsbn('043942089x')).toEqual({
      isbn13: '9780439420891',
      isbn10: '043942089X',
    });
    expect(normalizeIsbn('not-an-isbn')).toBeNull();
    expect(normalizeIsbn('')).toBeNull();
  });
});
