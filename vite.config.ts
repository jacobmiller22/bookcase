import { execSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { cloudflare } from '@cloudflare/vite-plugin';
import { VitePWA } from 'vite-plugin-pwa';
import basicSsl from '@vitejs/plugin-basic-ssl';

function readAppBuildInfo(): { version: string; buildId: string; releasedAt: string } {
  let version = '0.0.0';
  try {
    const pkg = JSON.parse(
      readFileSync(new URL('./package.json', import.meta.url), 'utf-8'),
    ) as { version?: string };
    if (typeof pkg.version === 'string' && pkg.version.trim().length > 0) {
      version = pkg.version.trim();
    }
  } catch {
    // Fallback to 0.0.0 if package.json cannot be read.
  }

  let buildId = 'dev';
  try {
    const sha = execSync('git rev-parse --short HEAD', {
      stdio: ['ignore', 'pipe', 'ignore'],
    })
      .toString()
      .trim();
    if (sha.length > 0) {
      buildId = sha;
    }
  } catch {
    // Fallback to dev if git is unavailable.
  }

  return {
    version,
    buildId,
    releasedAt: new Date().toISOString(),
  };
}

export default defineConfig(() => {
  const useHttps = process.env.VITE_HTTPS === '1';
  const buildInfo = readAppBuildInfo();

  return {
    define: {
      __APP_VERSION__: JSON.stringify(buildInfo.version),
      __APP_BUILD_ID__: JSON.stringify(buildInfo.buildId),
      __APP_RELEASED_AT__: JSON.stringify(buildInfo.releasedAt),
    },
    plugins: [
      react(),
      tailwindcss(),
      cloudflare(),
      VitePWA({
        registerType: 'autoUpdate',
        injectRegister: false,
        includeAssets: [
          'apple-touch-icon-180.png',
          'icon-192.png',
          'icon-512.png',
        ],
        manifest: {
          name: 'Bookcase',
          short_name: 'Bookcase',
          description: 'Personal home library & ISBN barcode scanner',
          display: 'standalone',
          orientation: 'portrait',
          theme_color: '#16100C',
          background_color: '#120C08',
          icons: [
            {
              src: 'icon-192.png',
              sizes: '192x192',
              type: 'image/png',
            },
            {
              src: 'icon-512.png',
              sizes: '512x512',
              type: 'image/png',
            },
            {
              src: 'icon-512.png',
              sizes: '512x512',
              type: 'image/png',
              purpose: 'maskable',
            },
          ],
        },
        workbox: {
          skipWaiting: true,
          clientsClaim: true,
          navigateFallbackDenylist: [/^\/api\//],
          runtimeCaching: [
            {
              urlPattern: /^\/api\/catalog\/.*/i,
              handler: 'StaleWhileRevalidate',
              options: {
                cacheName: 'bookcase-catalog-v1',
                expiration: {
                  maxEntries: 300,
                  maxAgeSeconds: 60 * 60 * 24 * 7,
                },
                cacheableResponse: {
                  statuses: [200],
                },
              },
            },
            {
              urlPattern: /^https:\/\/covers\.openlibrary\.org\/.*/i,
              handler: 'CacheFirst',
              options: {
                cacheName: 'bookcase-openlibrary-covers-v1',
                expiration: {
                  maxEntries: 300,
                  maxAgeSeconds: 60 * 60 * 24 * 30,
                },
                cacheableResponse: {
                  statuses: [0, 200],
                },
              },
            },
            {
              urlPattern: /^\/api\/.*/i,
              handler: 'NetworkOnly',
            },
          ],
        },
      }),
      ...(useHttps ? [basicSsl()] : []),
    ],
  };
});
