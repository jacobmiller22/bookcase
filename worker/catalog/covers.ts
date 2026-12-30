import { CATALOG_USER_AGENT, createCombinedSignal } from './providers';

export const COVER_KEY_PREFIX = 'covers/v1/isbn/';
export const MAX_COVER_BYTES = 4 * 1024 * 1024;
const DEFAULT_COVER_FETCH_TIMEOUT_MS = 4000;

const ALLOWED_COVER_HOSTS = new Set([
  'covers.openlibrary.org',
  'archive.org',
  'isbn.io',
  'images.isbndb.com',
  'books.google.com',
  'books.googleusercontent.com',
]);

const ALLOWED_COVER_HOST_SUFFIXES = ['.archive.org', '.isbn.io'];

const LEGACY_COVER_HOSTS = new Set([
  'covers.openlibrary.org',
  'archive.org',
  'isbn.io',
  'images.isbndb.com',
  'books.google.com',
  'books.googleusercontent.com',
]);

export type SupportedCoverMime =
  | 'image/jpeg'
  | 'image/png'
  | 'image/webp'
  | 'image/gif';

export interface InspectedImage {
  readonly contentType: SupportedCoverMime;
  readonly width: number;
  readonly height: number;
}

export type CoverIngestResult =
  | {
      readonly status: 'stored';
      readonly r2Key: string;
      readonly sourceUrl: string | null;
      readonly contentType: string;
      readonly bytes: number;
    }
  | { readonly status: 'missing' };

export function buildCoverR2Key(isbn13: string): string {
  return `${COVER_KEY_PREFIX}${isbn13}`;
}

export function buildCoverCdnUrl(coversBaseUrl: string, r2Key: string): string {
  const base = coversBaseUrl.replace(/\/+$/, '');
  const key = r2Key.replace(/^\/+/, '');
  return `${base}/${key}`;
}

export function isLegacyThirdPartyCoverUrl(url: string | null | undefined): boolean {
  if (!url || typeof url !== 'string') {
    return false;
  }
  try {
    const parsed = new URL(url);
    const host = parsed.hostname.toLowerCase();
    return (
      LEGACY_COVER_HOSTS.has(host) ||
      host.endsWith('.archive.org') ||
      host.endsWith('.isbn.io')
    );
  } catch {
    return false;
  }
}

export function isAllowedCoverHost(hostname: string): boolean {
  const normalized = hostname.toLowerCase();
  if (ALLOWED_COVER_HOSTS.has(normalized)) {
    return true;
  }
  return ALLOWED_COVER_HOST_SUFFIXES.some((suffix) => normalized.endsWith(suffix));
}

function isAllowedHttpsCoverUrl(rawUrl: string): boolean {
  try {
    const url = new URL(rawUrl);
    return url.protocol === 'https:' && isAllowedCoverHost(url.hostname);
  } catch {
    return false;
  }
}

function readUint16BE(bytes: Uint8Array, offset: number): number {
  return (bytes[offset]! << 8) | bytes[offset + 1]!;
}

function readUint16LE(bytes: Uint8Array, offset: number): number {
  return bytes[offset]! | (bytes[offset + 1]! << 8);
}

function readUint32BE(bytes: Uint8Array, offset: number): number {
  return (
    ((bytes[offset]! << 24) |
      (bytes[offset + 1]! << 16) |
      (bytes[offset + 2]! << 8) |
      bytes[offset + 3]!) >>>
    0
  );
}

function readUint24LE(bytes: Uint8Array, offset: number): number {
  return bytes[offset]! | (bytes[offset + 1]! << 8) | (bytes[offset + 2]! << 16);
}

function parsePngDimensions(bytes: Uint8Array): { width: number; height: number } | null {
  if (bytes.length < 24) return null;
  if (
    bytes[0] !== 0x89 ||
    bytes[1] !== 0x50 ||
    bytes[2] !== 0x4e ||
    bytes[3] !== 0x47 ||
    bytes[4] !== 0x0d ||
    bytes[5] !== 0x0a ||
    bytes[6] !== 0x1a ||
    bytes[7] !== 0x0a
  ) {
    return null;
  }
  const width = readUint32BE(bytes, 16);
  const height = readUint32BE(bytes, 20);
  return width > 0 && height > 0 ? { width, height } : null;
}

function parseGifDimensions(bytes: Uint8Array): { width: number; height: number } | null {
  if (bytes.length < 10) return null;
  if (bytes[0] !== 0x47 || bytes[1] !== 0x49 || bytes[2] !== 0x46 || bytes[3] !== 0x38) {
    return null;
  }
  if ((bytes[4] !== 0x37 && bytes[4] !== 0x39) || bytes[5] !== 0x61) {
    return null;
  }
  const width = readUint16LE(bytes, 6);
  const height = readUint16LE(bytes, 8);
  return width > 0 && height > 0 ? { width, height } : null;
}

function parseJpegDimensions(bytes: Uint8Array): { width: number; height: number } | null {
  if (bytes.length < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8) {
    return null;
  }
  let offset = 2;
  while (offset + 3 < bytes.length) {
    if (bytes[offset] !== 0xff) {
      offset += 1;
      continue;
    }
    while (offset < bytes.length && bytes[offset] === 0xff) {
      offset += 1;
    }
    if (offset >= bytes.length) break;
    const marker = bytes[offset]!;
    offset += 1;

    // Standalone markers (RST, SOI, EOI, TEM)
    if (marker === 0x00 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd9)) {
      continue;
    }
    if (offset + 1 >= bytes.length) break;
    const segmentLength = readUint16BE(bytes, offset);
    if (segmentLength < 2) break;

    const isSof =
      (marker >= 0xc0 && marker <= 0xc3) ||
      (marker >= 0xc5 && marker <= 0xc7) ||
      (marker >= 0xc9 && marker <= 0xcb) ||
      (marker >= 0xcd && marker <= 0xcf);
    if (isSof && offset + 6 < bytes.length) {
      const height = readUint16BE(bytes, offset + 3);
      const width = readUint16BE(bytes, offset + 5);
      return width > 0 && height > 0 ? { width, height } : null;
    }

    offset += segmentLength;
  }
  return null;
}

function parseWebpDimensions(bytes: Uint8Array): { width: number; height: number } | null {
  if (bytes.length < 30) return null;
  if (
    bytes[0] !== 0x52 ||
    bytes[1] !== 0x49 ||
    bytes[2] !== 0x46 ||
    bytes[3] !== 0x46 ||
    bytes[8] !== 0x57 ||
    bytes[9] !== 0x45 ||
    bytes[10] !== 0x42 ||
    bytes[11] !== 0x50
  ) {
    return null;
  }

  const chunk = String.fromCharCode(bytes[12]!, bytes[13]!, bytes[14]!, bytes[15]!);
  if (chunk === 'VP8 ' && bytes.length >= 30) {
    const width = readUint16LE(bytes, 26) & 0x3fff;
    const height = readUint16LE(bytes, 28) & 0x3fff;
    return width > 0 && height > 0 ? { width, height } : null;
  }
  if (chunk === 'VP8L' && bytes.length >= 25) {
    const b0 = bytes[21]!;
    const b1 = bytes[22]!;
    const b2 = bytes[23]!;
    const b3 = bytes[24]!;
    const bits = b0 | (b1 << 8) | (b2 << 16) | (b3 << 24);
    const width = (bits & 0x3fff) + 1;
    const height = ((bits >> 14) & 0x3fff) + 1;
    return width > 0 && height > 0 ? { width, height } : null;
  }
  if (chunk === 'VP8X' && bytes.length >= 30) {
    const width = readUint24LE(bytes, 24) + 1;
    const height = readUint24LE(bytes, 27) + 1;
    return width > 0 && height > 0 ? { width, height } : null;
  }
  return null;
}

/**
 * Inspects raw image bytes via magic bytes and binary header dimensions.
 * Rejects unknown formats and 1x1 placeholder images.
 */
export function inspectImageBytes(bytes: Uint8Array): InspectedImage | null {
  if (bytes.length === 0 || bytes.length > MAX_COVER_BYTES) {
    return null;
  }

  const png = parsePngDimensions(bytes);
  if (png) {
    return png.width > 1 && png.height > 1
      ? { contentType: 'image/png', width: png.width, height: png.height }
      : null;
  }

  const gif = parseGifDimensions(bytes);
  if (gif) {
    return gif.width > 1 && gif.height > 1
      ? { contentType: 'image/gif', width: gif.width, height: gif.height }
      : null;
  }

  const jpeg = parseJpegDimensions(bytes);
  if (jpeg) {
    return jpeg.width > 1 && jpeg.height > 1
      ? { contentType: 'image/jpeg', width: jpeg.width, height: jpeg.height }
      : null;
  }

  const webp = parseWebpDimensions(bytes);
  if (webp) {
    return webp.width > 1 && webp.height > 1
      ? { contentType: 'image/webp', width: webp.width, height: webp.height }
      : null;
  }

  return null;
}

export async function ingestBookCoverToR2(params: {
  readonly r2: R2Bucket;
  readonly isbn13: string;
  readonly candidateUrls: readonly string[];
  readonly source: string;
  readonly fetchImpl?: typeof fetch;
  readonly timeoutMs?: number;
}): Promise<CoverIngestResult> {
  const r2Key = buildCoverR2Key(params.isbn13);

  try {
    const existing = await params.r2.head(r2Key);
    if (existing) {
      return {
        status: 'stored',
        r2Key,
        sourceUrl: existing.customMetadata?.sourceUrl ?? null,
        contentType: existing.httpMetadata?.contentType ?? 'image/jpeg',
        bytes: existing.size,
      };
    }
  } catch {
    // Proceed to fetch on transient head error; put will still succeed if R2 is healthy.
  }

  const fetchImpl = params.fetchImpl ?? globalThis.fetch.bind(globalThis);
  const timeoutMs = params.timeoutMs ?? DEFAULT_COVER_FETCH_TIMEOUT_MS;

  for (const candidateUrl of params.candidateUrls) {
    if (!isAllowedHttpsCoverUrl(candidateUrl)) {
      continue;
    }

    const combined = createCombinedSignal(timeoutMs, undefined, 'Book cover');
    try {
      const response = await fetchImpl(candidateUrl, {
        signal: combined.signal,
        headers: { 'User-Agent': CATALOG_USER_AGENT },
      });

      if (!response.ok) {
        continue;
      }

      if (response.url && !isAllowedHttpsCoverUrl(response.url)) {
        continue;
      }

      const contentLengthHeader = response.headers.get('content-length');
      if (contentLengthHeader) {
        const declaredSize = Number.parseInt(contentLengthHeader, 10);
        if (Number.isFinite(declaredSize) && declaredSize > MAX_COVER_BYTES) {
          continue;
        }
      }

      const buffer = await response.arrayBuffer();
      const bytes = new Uint8Array(buffer);
      const inspected = inspectImageBytes(bytes);
      if (!inspected) {
        continue;
      }

      await params.r2.put(r2Key, buffer, {
        httpMetadata: {
          contentType: inspected.contentType,
          cacheControl: 'public, max-age=31536000, immutable',
        },
        customMetadata: {
          isbn13: params.isbn13,
          source: params.source,
          sourceUrl: candidateUrl,
          width: String(inspected.width),
          height: String(inspected.height),
          ingestedAt: new Date().toISOString(),
        },
      });

      return {
        status: 'stored',
        r2Key,
        sourceUrl: candidateUrl,
        contentType: inspected.contentType,
        bytes: bytes.byteLength,
      };
    } catch {
      // Try next candidate URL
    } finally {
      combined.cleanup();
    }
  }

  return { status: 'missing' };
}
