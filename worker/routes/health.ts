import { Hono } from 'hono';
import { checkDatabaseHealth } from '../db';
import type { AppBindings } from '../env';

const KV_HEALTH_KEY = '__health_check__';
const R2_HEALTH_KEY = '__health_check__';

export const healthRoutes = new Hono<AppBindings>();

healthRoutes.get('/', async (c) => {
  const allowDevAuth = c.env.ALLOW_DEV_AUTH === 'true';

  const [dbOutcome, kvOutcome, r2Outcome] = await Promise.all([
    checkDatabaseHealth(c.env.DB),
    c.env.KV.get(KV_HEALTH_KEY)
      .then(() => ({ ok: true as const }))
      .catch((error: unknown) => ({
        ok: false as const,
        error: error instanceof Error ? error.message : String(error),
      })),
    c.env.COVERS.head(R2_HEALTH_KEY)
      .then(() => ({ ok: true as const }))
      .catch((error: unknown) => ({
        ok: false as const,
        error: error instanceof Error ? error.message : String(error),
      })),
  ]);

  if (!dbOutcome.ok || !kvOutcome.ok || !r2Outcome.ok) {
    return c.json(
      {
        error: {
          code: 'SERVICE_UNAVAILABLE',
          message: 'One or more backing services are unavailable',
          details: {
            db: dbOutcome.ok ? 'ok' : 'error',
            kv: kvOutcome.ok ? 'ok' : 'error',
            r2: r2Outcome.ok ? 'ok' : 'error',
            ...(dbOutcome.error ? { dbError: dbOutcome.error } : {}),
            ...('error' in kvOutcome && kvOutcome.error ? { kvError: kvOutcome.error } : {}),
            ...('error' in r2Outcome && r2Outcome.error ? { r2Error: r2Outcome.error } : {}),
          },
        },
      },
      503,
    );
  }

  return c.json(
    {
      data: {
        status: 'ok',
        db: 'ok',
        kv: 'ok',
        r2: 'ok',
        allowDevAuth,
      },
    },
    200,
  );
});
