import { describe, expect, it, vi } from 'vitest';
import { createR2Double } from '../../test/r2Double';
import {
  buildCoverCdnUrl,
  buildCoverR2Key,
  ingestBookCoverToR2,
  inspectImageBytes,
  isAllowedCoverHost,
  isLegacyThirdPartyCoverUrl,
} from '../covers';

function makePngBytes(width: number, height: number): Uint8Array {
  const bytes = new Uint8Array(24);
  bytes.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], 0);
  const view = new DataView(bytes.buffer);
  view.setUint32(16, width, false);
  view.setUint32(20, height, false);
  return bytes;
}

function makeGifBytes(width: number, height: number): Uint8Array {
  const bytes = new Uint8Array(10);
  bytes.set([0x47, 0x49, 0x46, 0x38, 0x39, 0x61], 0);
  const view = new DataView(bytes.buffer);
  view.setUint16(6, width, true);
  view.setUint16(8, height, true);
  return bytes;
}

function makeJpegBytes(width: number, height: number): Uint8Array {
  return new Uint8Array([
    0xff, 0xd8,
    0xff, 0xc0,
    0x00, 0x11,
    0x08,
    (height >> 8) & 0xff, height & 0xff,
    (width >> 8) & 0xff, width & 0xff,
    0x03,
    0xff, 0xd9,
  ]);
}

describe('worker/catalog/covers', () => {
  it('inspects PNG, JPEG, and GIF headers and rejects 1x1 placeholders and non-images', () => {
    expect(inspectImageBytes(makePngBytes(400, 600))).toEqual({
      contentType: 'image/png',
      width: 400,
      height: 600,
    });
    expect(inspectImageBytes(makeJpegBytes(300, 450))).toEqual({
      contentType: 'image/jpeg',
      width: 300,
      height: 450,
    });
    expect(inspectImageBytes(makeGifBytes(1, 1))).toBeNull();
    expect(inspectImageBytes(makePngBytes(1, 1))).toBeNull();
    expect(inspectImageBytes(new TextEncoder().encode('<html>not an image</html>'))).toBeNull();
  });

  it('enforces SSRF host allowlist and legacy cover URL detection', () => {
    expect(isAllowedCoverHost('covers.openlibrary.org')).toBe(true);
    expect(isAllowedCoverHost('books.google.com')).toBe(true);
    expect(isAllowedCoverHost('169.254.169.254')).toBe(false);
    expect(isAllowedCoverHost('evil.example.com')).toBe(false);

    expect(isLegacyThirdPartyCoverUrl('https://covers.openlibrary.org/b/id/1-L.jpg')).toBe(true);
    expect(isLegacyThirdPartyCoverUrl('https://covers.bookcase.jacobmiller22.com/covers/v1/isbn/9780441172719')).toBe(false);
    expect(buildCoverCdnUrl('https://covers.bookcase.jacobmiller22.com/', 'covers/v1/isbn/9780441172719')).toBe(
      'https://covers.bookcase.jacobmiller22.com/covers/v1/isbn/9780441172719',
    );
  });

  it('is write-once idempotent when R2 already has the cover', async () => {
    const r2 = createR2Double();
    const key = buildCoverR2Key('9780441172719');
    await r2.put(key, makePngBytes(200, 300), {
      httpMetadata: { contentType: 'image/png' },
      customMetadata: { sourceUrl: 'https://covers.openlibrary.org/b/id/1-L.jpg' },
    });

    const fetchMock = vi.fn<typeof fetch>();
    const res = await ingestBookCoverToR2({
      r2,
      isbn13: '9780441172719',
      candidateUrls: ['https://covers.openlibrary.org/b/id/1-L.jpg'],
      source: 'open-library',
      fetchImpl: fetchMock,
    });

    expect(res.status).toBe('stored');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('skips disallowed hosts, 1x1 placeholders, and falls through to valid second candidate', async () => {
    const r2 = createR2Double();
    const validJpeg = makeJpegBytes(320, 480);

    const fetchMock = vi.fn<typeof fetch>(async (input) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      if (url.includes('placeholder')) {
        return new Response(makeGifBytes(1, 1), { status: 200 });
      }
      return new Response(validJpeg, { status: 200 });
    });

    const res = await ingestBookCoverToR2({
      r2,
      isbn13: '9780441172719',
      candidateUrls: [
        'http://127.0.0.1/secret.png',
        'https://covers.openlibrary.org/b/id/placeholder-L.jpg',
        'https://isbn.io/covers/valid.jpg',
      ],
      source: 'merged',
      fetchImpl: fetchMock,
    });

    expect(res).toEqual({
      status: 'stored',
      r2Key: 'covers/v1/isbn/9780441172719',
      sourceUrl: 'https://isbn.io/covers/valid.jpg',
      contentType: 'image/jpeg',
      bytes: validJpeg.byteLength,
    });
    expect(r2.store.has('covers/v1/isbn/9780441172719')).toBe(true);
  });
});
