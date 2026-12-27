import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { VitePWA } from 'vite-plugin-pwa';
import basicSsl from '@vitejs/plugin-basic-ssl';

export default defineConfig(() => {
  const useHttps = process.env.VITE_HTTPS === '1';

  return {
    plugins: [
      react(),
      tailwindcss(),
      VitePWA({
        registerType: 'autoUpdate',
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
          theme_color: '#ffffff',
          background_color: '#f8fafc',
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
          runtimeCaching: [
            {
              urlPattern: /^https:\/\/openlibrary\.org\/.*/i,
              handler: 'NetworkOnly',
            },
          ],
        },
      }),
      ...(useHttps ? [basicSsl()] : []),
    ],
  };
});
