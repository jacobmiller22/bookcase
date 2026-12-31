import { Hono } from 'hono';
import type { AppBindings } from './env';
import {
  apiErrorHandler,
  attachSession,
  csrfOriginGuard,
  noStoreApiCache,
} from './middleware';
import { authRoutes } from './routes/auth';
import { catalogRoutes } from './routes/catalog';
import { clubsRoutes } from './routes/clubs';
import { feedRoutes } from './routes/feed';
import { feedbackRoutes } from './routes/feedback';
import { healthRoutes } from './routes/health';
import { meRoutes } from './routes/me';
import { postsRoutes } from './routes/posts';
import { usersRoutes } from './routes/users';

export const app = new Hono<AppBindings>();

app.onError(apiErrorHandler);

// Public, anonymous, cacheable catalog endpoints (no session cookie or no-store middleware)
app.route('/api/catalog', catalogRoutes);

app.use('/api/*', noStoreApiCache);
app.use('/api/*', attachSession);
app.use('/api/*', csrfOriginGuard);

app.route('/api/health', healthRoutes);
app.route('/api/auth', authRoutes);
app.route('/api/me', meRoutes);
app.route('/api/users', usersRoutes);
app.route('/api/posts', postsRoutes);
app.route('/api/feed', feedRoutes);
app.route('/api/feedback', feedbackRoutes);
app.route('/api/clubs', clubsRoutes);

// Unknown /api/* routes always return structured 404 JSON and never fall through to SPA HTML.
app.all('/api/*', (c) => {
  return c.json(
    {
      error: {
        code: 'NOT_FOUND',
        message: 'API route not found',
      },
    },
    404,
  );
});

// Fallback for non-API requests if invoked directly in tests or dev without asset short-circuiting.
app.all('*', async (c) => {
  if (c.env.ASSETS) {
    return c.env.ASSETS.fetch(c.req.raw);
  }
  return c.text('Not Found', 404);
});

export default app;
