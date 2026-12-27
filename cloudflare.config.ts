import { defineConfig } from 'cf/config';

export default defineConfig({
  worker: {
    name: 'bookcase',
    compatibilityDate: '2026-12-27',
    domains: ['bookcase.jacobmiller22.com'],
    previewUrls: true,
    assets: {
      notFoundHandling: 'single-page-application',
    },
  },
});
