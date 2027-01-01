import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig({
  // Changes with every build, so an offline copy saved by an older version of
  // the app has its settings tab parsed again with the current rules.
  // The other two say which version this is, under More. Cloudflare Pages gives the commit.
  define: {
    __BUILD_ID__: JSON.stringify(Date.now().toString(36)),
    __BUILT_AT__: JSON.stringify(new Date().toISOString()),
    __COMMIT__: JSON.stringify((process.env.CF_PAGES_COMMIT_SHA ?? '').slice(0, 7)),
  },
  plugins: [
    react(),
    VitePWA({
      // A new version waits for a tap on "Update" (see src/appUpdate.ts)
      // instead of reloading the app by itself mid-use.
      registerType: 'prompt',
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
        // These have to reach the site. Otherwise somebody whose Cloudflare Access login ran out could never log in again,
        // because the copy of the app on the device answers every address.
        navigateFallbackDenylist: [/^\/cdn-cgi\//, /^\/login$/],
        runtimeCaching: [],
      },
    }),
  ],
  test: {
    environment: 'node',
    // The Windows tool in desktop/ is a project of its own, with its own tests.
    exclude: ['**/node_modules/**', 'desktop/**'],
  },
});
