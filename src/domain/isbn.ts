import { InvalidIsbnError } from './errors';
import type { NormalizedIsbn } from './models';

/**
 * Strips hyphens and whitespace from an ISBN string and uppercases 'x'.
 */
export function stripIsbnFormatting(raw: string): string {
  return raw.replace(/[-\s]/g, '').toUpperCase();
}

/**
 * Validates a 13-digit ISBN-13 checksum (digits only).
 */
export function isValidIsbn13(code: string): boolean {
  if (!/^\d{13}$/.test(code)) {
    return false;
  }
  let sum = 0;
  for (let i = 0; i < 12; i += 1) {
    const digit = Number(code[i]);
    sum += digit * (i % 2 === 0 ? 1 : 3);
  }
  const checkDigit = (10 - (sum % 10)) % 10;
  return checkDigit === Number(code[12]);
}

/**
 * Validates a 10-character ISBN-10 checksum (9 digits + 0-9 or X).
 */
export function isValidIsbn10(code: string): boolean {
  if (!/^\d{9}[\dX]$/.test(code)) {
    return false;
  }
  let sum = 0;
  for (let i = 0; i < 10; i += 1) {
    const ch = code[i];
    const value = ch === 'X' ? 10 : Number(ch);
    sum += value * (10 - i);
  }
  return sum % 11 === 0;
}

/**
 * Converts a valid ISBN-10 to its 13-digit ISBN-13 equivalent with 978 prefix.
 */
export function isbn10ToIsbn13(isbn10: string): string {
  const clean = stripIsbnFormatting(isbn10);
  if (!isValidIsbn10(clean)) {
    throw new InvalidIsbnError(isbn10);
  }
  const core = `978${clean.slice(0, 9)}`;
  let sum = 0;
  for (let i = 0; i < 12; i += 1) {
    sum += Number(core[i]) * (i % 2 === 0 ? 1 : 3);
  }
  const checkDigit = (10 - (sum % 10)) % 10;
  return `${core}${checkDigit}`;
}

/**
 * Normalizes a raw ISBN-10 or ISBN-13 string into a canonical ISBN-13 (and optional ISBN-10).
 * Returns null if the input is not a valid ISBN.
 */
export function normalizeIsbn(raw: string): NormalizedIsbn | null {
  const clean = stripIsbnFormatting(raw);
  if (isValidIsbn13(clean)) {
    return { isbn13: clean, isbn10: null };
  }
  if (isValidIsbn10(clean)) {
    return { isbn13: isbn10ToIsbn13(clean), isbn10: clean };
  }
  return null;
}
