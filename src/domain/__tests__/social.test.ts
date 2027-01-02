import { describe, expect, it } from 'vitest';
import {
  BOOKCASE_CANONICAL_ORIGIN,
  buildProfilePath,
  buildProfileUrl,
  parseProfileHandleFromPath,
  parseProfileHandleFromQrPayload,
} from '../social';

describe('domain/social', () => {
  it('parseProfileHandleFromPath extracts and normalizes valid /u/:handle paths', () => {
    expect(parseProfileHandleFromPath('/u/alice')).toBe('alice');
    expect(parseProfileHandleFromPath('/u/Alice_99/')).toBe('alice_99');
    expect(parseProfileHandleFromPath('/u/@Bob_Reader')).toBe('bob_reader');
    expect(parseProfileHandleFromPath('/')).toBeNull();
    expect(parseProfileHandleFromPath('/u/')).toBeNull();
    expect(parseProfileHandleFromPath('/u/ab')).toBeNull();
    expect(parseProfileHandleFromPath('/u/alice/extra')).toBeNull();
    expect(parseProfileHandleFromPath('/u/alice-bad')).toBeNull();
  });

  it('buildProfilePath builds normalized /u/:handle path', () => {
    expect(buildProfilePath('Alice')).toBe('/u/alice');
    expect(buildProfilePath('@Bob_99')).toBe('/u/bob_99');
  });

  it('buildProfileUrl uses provided valid origin or falls back to canonical origin', () => {
    expect(buildProfileUrl('Alice')).toBe(`${BOOKCASE_CANONICAL_ORIGIN}/u/alice`);
    expect(buildProfileUrl('@Bob_99', 'https://feat-qr-bookcase.workers.dev/')).toBe(
      'https://feat-qr-bookcase.workers.dev/u/bob_99',
    );
    expect(buildProfileUrl('alice', 'not-a-url')).toBe(
      `${BOOKCASE_CANONICAL_ORIGIN}/u/alice`,
    );
    expect(buildProfileUrl('alice', 'javascript:alert(1)')).toBe(
      `${BOOKCASE_CANONICAL_ORIGIN}/u/alice`,
    );
  });

  it('parseProfileHandleFromQrPayload accepts canonical, current origin, preview workers.dev, and relative /u/ paths', () => {
    expect(
      parseProfileHandleFromQrPayload('https://bookcase.jacobmiller22.com/u/Alice'),
    ).toBe('alice');
    expect(
      parseProfileHandleFromQrPayload(
        'https://bookcase.jacobmiller22.com/u/@Bob_99/?utm_source=qr#shelves',
      ),
    ).toBe('bob_99');
    expect(
      parseProfileHandleFromQrPayload(
        'http://localhost:5173/u/alice',
        'http://localhost:5173',
      ),
    ).toBe('alice');
    expect(
      parseProfileHandleFromQrPayload(
        'https://feat-qr-bookcase.jacobmiller.workers.dev/u/alice',
      ),
    ).toBe('alice');
    expect(parseProfileHandleFromQrPayload('/u/Alice_99/')).toBe('alice_99');
  });

  it('parseProfileHandleFromQrPayload rejects unrelated hosts, invalid protocols, and non-profile paths', () => {
    expect(parseProfileHandleFromQrPayload('')).toBeNull();
    expect(parseProfileHandleFromQrPayload('https://reddit.com/u/alice')).toBeNull();
    expect(
      parseProfileHandleFromQrPayload('https://unrelated-app.workers.dev/u/alice'),
    ).toBeNull();
    expect(
      parseProfileHandleFromQrPayload('javascript:alert(1)', 'http://localhost:5173'),
    ).toBeNull();
    expect(
      parseProfileHandleFromQrPayload('https://bookcase.jacobmiller22.com/clubs/sci-fi'),
    ).toBeNull();
    expect(
      parseProfileHandleFromQrPayload('https://bookcase.jacobmiller22.com/u/ab'),
    ).toBeNull();
  });
});
