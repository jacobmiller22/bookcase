#!/usr/bin/env node
/* global process, fetch, console */
/**
 * Copies a deterministic slim sample of cached book covers from the shared
 * `bookcase-covers` R2 bucket into an isolated test bucket (`bookcase-covers-slim`)
 * for safe mutation or re-encoding testing.
 *
 * Usage:
 *   pnpm run r2:slim-copy [--limit 25] [--prefix covers/v1/] [--dest bookcase-covers-slim]
 */

import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const DEFAULT_ACCOUNT_ID = '6290c7cd5d9834b6f16e06b4ed67e663';
const SOURCE_BUCKET = 'bookcase-covers';
const DEFAULT_DEST_BUCKET = 'bookcase-covers-slim';
const DEFAULT_PREFIX = 'covers/v1/';
const DEFAULT_LIMIT = 25;

function loadEnvLocalIfPresent() {
  const envPath = resolve(process.cwd(), '.env.local');
  if (!existsSync(envPath)) return;
  const content = readFileSync(envPath, 'utf8');
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const eqIndex = line.indexOf('=');
    if (eqIndex <= 0) continue;
    const key = line.slice(0, eqIndex).trim();
    let value = line.slice(eqIndex + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    if (!process.env[key]) {
      process.env[key] = value;
    }
  }
}

function parseArgs(argv) {
  let limit = DEFAULT_LIMIT;
  let prefix = DEFAULT_PREFIX;
  let dest = DEFAULT_DEST_BUCKET;

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--limit' && argv[i + 1]) {
      limit = Number.parseInt(argv[i + 1], 10);
      i += 1;
    } else if (arg === '--prefix' && argv[i + 1]) {
      prefix = argv[i + 1];
      i += 1;
    } else if (arg === '--dest' && argv[i + 1]) {
      dest = argv[i + 1];
      i += 1;
    }
  }

  if (!Number.isInteger(limit) || limit < 1 || limit > 500) {
    throw new Error('--limit must be an integer between 1 and 500');
  }
  if (!dest || dest === SOURCE_BUCKET) {
    throw new Error(
      `Refusing to write to primary bucket "${SOURCE_BUCKET}". Destination must be an isolated test bucket (e.g. "${DEFAULT_DEST_BUCKET}").`,
    );
  }

  return { limit, prefix, dest };
}

async function main() {
  loadEnvLocalIfPresent();
  const { limit, prefix, dest } = parseArgs(process.argv.slice(2));

  const token = process.env.CLOUDFLARE_API_TOKEN;
  const accountId = process.env.CLOUDFLARE_ACCOUNT_ID || DEFAULT_ACCOUNT_ID;
  if (!token) {
    throw new Error('CLOUDFLARE_API_TOKEN is required (export it or set it in .env.local)');
  }

  const baseApi = `https://api.cloudflare.com/client/v4/accounts/${accountId}/r2/buckets`;
  const authHeaders = { Authorization: `Bearer ${token}` };

  const listUrl = `${baseApi}/${encodeURIComponent(SOURCE_BUCKET)}/objects?prefix=${encodeURIComponent(prefix)}&per_page=${limit}`;
  const listRes = await fetch(listUrl, { headers: authHeaders });
  if (!listRes.ok) {
    throw new Error(`Failed to list ${SOURCE_BUCKET}: HTTP ${listRes.status}`);
  }

  const listPayload = await listRes.json();
  const objects = Array.isArray(listPayload.result) ? listPayload.result.slice(0, limit) : [];
  if (objects.length === 0) {
    console.log(`No objects found in "${SOURCE_BUCKET}" matching prefix "${prefix}".`);
    return;
  }

  console.log(`Copying ${objects.length} object(s) from "${SOURCE_BUCKET}" -> "${dest}"...`);
  let copied = 0;

  for (const obj of objects) {
    const key = obj.key;
    if (typeof key !== 'string' || !key) continue;

    const encodedKey = key.split('/').map(encodeURIComponent).join('/');
    const getRes = await fetch(`${baseApi}/${encodeURIComponent(SOURCE_BUCKET)}/objects/${encodedKey}`, {
      headers: authHeaders,
    });
    if (!getRes.ok) {
      throw new Error(`Failed to download ${key}: HTTP ${getRes.status}`);
    }

    const bytes = await getRes.arrayBuffer();
    const contentType = getRes.headers.get('content-type') || 'application/octet-stream';
    const cacheControl = getRes.headers.get('cache-control') || 'public, max-age=31536000, immutable';

    const putRes = await fetch(`${baseApi}/${encodeURIComponent(dest)}/objects/${encodedKey}`, {
      method: 'PUT',
      headers: {
        ...authHeaders,
        'Content-Type': contentType,
        'Cache-Control': cacheControl,
      },
      body: bytes,
    });

    if (!putRes.ok) {
      throw new Error(`Failed to upload ${key} to ${dest}: HTTP ${putRes.status}`);
    }
    copied += 1;
  }

  console.log(`Done. Copied ${copied} object(s) into "${dest}".`);
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : String(err));
  process.exit(1);
});
