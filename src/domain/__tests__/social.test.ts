import { describe, expect, it } from 'vitest';
import { buildProfilePath, parseProfileHandleFromPath } from '../social';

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
});
