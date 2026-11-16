import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig({
  // Changes with every build, so an offline copy saved by an older version of
  // the app (whose settings-tab parsing may differ) is dropped, not shown.
  define: { __BUILD_ID__: JSON.stringify(Date.now().toString(36)) },
  plugins: [
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      // Cloudflare Access sits in front of the site, so the manifest request
      // must carry the Access cookie.
      useCredentials: true,
      includeAssets: ['icon.svg'],
      manifest: {
        // Deliberately generic: nothing here should identify the owner.
        name: 'Dashboard',
        short_name: 'Dashboard',
        description: 'Personal dashboard',
        theme_color: '#0f172a',
        background_color: '#0f172a',
        display: 'standalone',
        start_url: '/',
        icons: [
          { src: 'icon.svg', sizes: 'any', type: 'image/svg+xml', purpose: 'any maskable' },
        ],
      },
      workbox: {
        // Only the app shell is cached. Google API responses (your data) are
        // never put in the service-worker cache.
        navigateFallback: '/index.html',
        runtimeCaching: [],
      },
    }),
  ],
  test: {
    environment: 'node',
  },
});
