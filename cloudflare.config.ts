import { bindings, defineConfig } from 'cf/config';
import type { InferEnv, UnwrapConfig } from 'cf/config';

const config = defineConfig(({ isPreview, mode }) => {
  const allowDevAuth =
    isPreview ||
    mode === 'development' ||
    process.env.BOOKCASE_ALLOW_DEV_AUTH === 'true';

  return {
    worker: {
      name: 'bookcase',
      compatibilityDate: '2026-12-27',
      entrypoint: './worker/index.ts',
      domains: ['bookcase.jacobmiller22.com'],
      previewUrls: true,
      observability: {
        enabled: true,
        traces: {
          enabled: true,
        },
      },
      assets: {
        notFoundHandling: 'single-page-application',
        runWorkerFirst: ['/api/*'],
      },
      env: {
        DB: bindings.d1(
          allowDevAuth
            ? {
                id: 'a26b9591-98ff-431c-9223-9a1d28492c5b',
                name: 'bookcase-preview',
              }
            : {
                id: '8edbdf22-c9ef-4b0a-a38f-8448b554c592',
                name: 'bookcase-prod',
              },
        ),
        KV: bindings.kv(
          allowDevAuth
            ? { id: '6712b26d6a35491daef530ec8a513bf5' }
            : { id: 'ea80dc4002134094abe71e6812124f42' },
        ),
        COVERS: bindings.r2({ name: 'bookcase-covers' }),
        COVERS_BASE_URL: bindings.text('https://covers.bookcase.jacobmiller22.com'),
        ALLOW_DEV_AUTH: bindings.text(allowDevAuth ? 'true' : 'false'),
        APP_ORIGIN: bindings.text(
          allowDevAuth ? '' : 'https://bookcase.jacobmiller22.com',
        ),
      },
    },
  };
});

export type Env = InferEnv<UnwrapConfig<typeof config>['worker']>;
export default config;
