import { Hono } from 'hono';
import { validateLibrarySnapshot } from '../../src/domain/libraryOperations';
import { CURRENT_SCHEMA_VERSION } from '../../src/domain/models';
import { createEmptyTombstones, type SyncTombstones } from '../../src/domain/sync';
import { warmCatalogIsbns } from '../catalog/service';
import { getCloudLibraryForUser, saveCloudLibraryForUser } from '../db';
import type { AppBindings } from '../env';
import { ApiError } from '../middleware';

export const libraryRoutes = new Hono<AppBindings>();

function parseTombstoneMap(raw: unknown, fieldName: string): Record<string, string> {
  if (raw === undefined) {
    return {};
  }
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new ApiError(400, 'INVALID_TOMBSTONES', `tombstones.${fieldName} must be an object`);
  }
  const result: Record<string, string> = {};
  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    if (typeof value !== 'string') {
      throw new ApiError(
        400,
        'INVALID_TOMBSTONES',
        `tombstones.${fieldName}.${key} must be an ISO timestamp string`,
      );
    }
    result[key] = value;
  }
  return result;
}

function parseTombstones(raw: unknown): SyncTombstones {
  if (raw === undefined) {
    return createEmptyTombstones();
  }
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new ApiError(400, 'INVALID_TOMBSTONES', 'tombstones must be an object');
  }
  const obj = raw as Record<string, unknown>;
  return {
    cases: parseTombstoneMap(obj.cases, 'cases'),
    shelves: parseTombstoneMap(obj.shelves, 'shelves'),
    books: parseTombstoneMap(obj.books, 'books'),
  };
}

libraryRoutes.get('/', async (c) => {
  const currentUser = c.get('authUser')!;
  const sinceRaw = c.req.query('sinceRevision');

  let sinceRevision: number | undefined;
  if (sinceRaw !== undefined) {
    if (!/^\d+$/.test(sinceRaw)) {
      throw new ApiError(
        400,
        'INVALID_REVISION',
        'sinceRevision must be a non-negative integer',
      );
    }
    sinceRevision = Number(sinceRaw);
  }

  const snapshot = await getCloudLibraryForUser(c.env.DB, currentUser.id, sinceRevision, {
    coversBaseUrl: c.env.COVERS_BASE_URL,
  });
  return c.json({ data: snapshot }, 200);
});

libraryRoutes.put('/', async (c) => {
  const currentUser = c.get('authUser')!;

  let body: Record<string, unknown>;
  try {
    const parsed: unknown = await c.req.json();
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      throw new ApiError(400, 'INVALID_JSON', 'Request body must be a JSON object');
    }
    body = parsed as Record<string, unknown>;
  } catch (err) {
    if (err instanceof ApiError) throw err;
    throw new ApiError(400, 'INVALID_JSON', 'Request body must be valid JSON');
  }

  if (
    typeof body.baseRevision !== 'number' ||
    !Number.isInteger(body.baseRevision) ||
    body.baseRevision < 0
  ) {
    throw new ApiError(
      400,
      'INVALID_BASE_REVISION',
      'baseRevision must be a non-negative integer',
    );
  }

  const tombstones = parseTombstones(body.tombstones);

  let validatedLibrary;
  try {
    validatedLibrary = validateLibrarySnapshot({
      schemaVersion: CURRENT_SCHEMA_VERSION,
      library: body.library,
    });
  } catch (err) {
    throw new ApiError(
      400,
      'INVALID_LIBRARY_SNAPSHOT',
      err instanceof Error ? err.message : 'Invalid library snapshot',
    );
  }

  if (validatedLibrary.ownerId !== currentUser.id) {
    throw new ApiError(
      403,
      'FORBIDDEN',
      'Library ownerId does not match authenticated user',
    );
  }

  const result = await saveCloudLibraryForUser(c.env.DB, {
    userId: currentUser.id,
    baseRevision: body.baseRevision,
    library: validatedLibrary,
    tombstones,
  });

  if (!result.ok) {
    const current = result.current;
    return c.json(
      {
        error: {
          code: 'REVISION_CONFLICT',
          message: 'Library has been updated on another device',
          details: {
            revision: current.revision,
            library: current.exists && !current.unchanged ? current.library : null,
            tombstones:
              current.exists && !current.unchanged
                ? current.tombstones
                : createEmptyTombstones(),
          },
        },
      },
      409,
    );
  }

  const warmPromise = warmCatalogIsbns(
    c.env,
    validatedLibrary.books.map((b) => b.isbn13),
    10,
  );
  try {
    c.executionCtx.waitUntil(warmPromise);
  } catch {
    void warmPromise;
  }

  return c.json(
    {
      data: {
        revision: result.revision,
        updatedAt: result.updatedAt,
      },
    },
    200,
  );
});
