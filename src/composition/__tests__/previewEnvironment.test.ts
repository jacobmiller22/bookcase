import { describe, expect, it } from 'vitest';
import { isPreviewEnvironment } from '../previewEnvironment';

describe('isPreviewEnvironment', () => {
  it('always returns false on the production hostname even with query or env flags', () => {
    expect(
      isPreviewEnvironment({
        hostname: 'bookcase.jacobmiller22.com',
        search: '?preview=1',
        envFlag: '1',
      }),
    ).toBe(false);
    expect(
      isPreviewEnvironment({
        hostname: 'BOOKCASE.JACOBMILLER22.COM',
        search: '?preview=true',
        envFlag: 'true',
      }),
    ).toBe(false);
  });

  it('returns true on *.workers.dev preview hostnames unless explicitly disabled', () => {
    expect(
      isPreviewEnvironment({
        hostname: 'feat-preview-data-seeding-bookcase.example.workers.dev',
        search: '',
      }),
    ).toBe(true);
    expect(
      isPreviewEnvironment({
        hostname: 'bookcase.example.workers.dev',
        search: '',
      }),
    ).toBe(true);
    expect(
      isPreviewEnvironment({
        hostname: 'bookcase.example.workers.dev',
        search: '?preview=0',
      }),
    ).toBe(false);
    expect(
      isPreviewEnvironment({
        hostname: 'bookcase.example.workers.dev',
        search: '?preview=false',
      }),
    ).toBe(false);
  });

  it('returns false on localhost/127.0.0.1 by default, and true when opted in', () => {
    expect(
      isPreviewEnvironment({
        hostname: '127.0.0.1',
        search: '',
        envFlag: undefined,
      }),
    ).toBe(false);
    expect(
      isPreviewEnvironment({
        hostname: 'localhost',
        search: '?preview=1',
      }),
    ).toBe(true);
    expect(
      isPreviewEnvironment({
        hostname: '127.0.0.1',
        search: '?preview=true',
      }),
    ).toBe(true);
    expect(
      isPreviewEnvironment({
        hostname: 'localhost',
        search: '',
        envFlag: '1',
      }),
    ).toBe(true);
    expect(
      isPreviewEnvironment({
        hostname: 'localhost',
        search: '?preview=0',
        envFlag: '1',
      }),
    ).toBe(false);
  });
});
