import { defineConfig } from 'vitest/config';
import preact from '@preact/preset-vite';
import { VitePWA } from 'vite-plugin-pwa';
import { SYNC_SERVER } from './src/shared/config';

/**
 * The content security policy the build writes into index.html (the dev server keeps its own
 * inline scripts, so it gets none). Everything comes from the app's own address, and the page may
 * contact one other: the sync server for shared expenses. Scripts and
 * styles allow no inline code: Preact sets `style` props through the CSSOM, which the policy does
 * not govern, so neither `'unsafe-inline'` nor `style-src-attr` is needed. Images also allow
 * `data:` and `blob:`. A download through a `blob:` link is a navigation, which no directive here
 * governs, and the policy carries no `sandbox`, which would stop it and the share sheet.
 */
export const CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self'",
  "img-src 'self' data: blob:",
  `connect-src 'self' ${SYNC_SERVER}`,
  "worker-src 'self'",
  "manifest-src 'self'",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'none'",
].join('; ');

export default defineConfig({
  base: './',
  plugins: [
    preact(),
    VitePWA({
      registerType: 'prompt',
      // main.tsx imports virtual:pwa-register, so nothing is injected into the page (an inline
      // registration script would break the policy).
      injectRegister: false,
      // The glob below already takes every icon; the plugin adds the manifest itself. Its own
      // lists of public assets and manifest icons would put each of them in the precache twice.
      includeManifestIcons: false,
      workbox: {
        // Shows notifications for shared expenses (public/push-sw.js). It makes no request.
        importScripts: ['push-sw.js'],
        // Every built file, so the app starts with the network off after one visit.
        globPatterns: ['**/*.{js,css,html,svg,png,ico}'],
        // A navigation the precache does not hold (a reload on #/history, a start from the Home
        // Screen) gets the app shell.
        navigateFallback: 'index.html',
        cleanupOutdatedCaches: true,
        // No runtime caching: the worker serves the precache and nothing else, and names no other address.
      },
      manifest: {
        // Fixed for good: a browser treats a changed id as a different app.
        id: 'budget-app',
        name: 'Budget',
        short_name: 'Budget',
        description: 'A monthly spending bucket that lives on this phone.',
        display: 'standalone',
        start_url: './',
        scope: './',
        background_color: '#F5F6F8',
        theme_color: '#F5F6F8',
        lang: 'en',
        icons: [
          { src: 'pwa-192x192.png', sizes: '192x192', type: 'image/png' },
          { src: 'pwa-512x512.png', sizes: '512x512', type: 'image/png' },
          { src: 'maskable-icon-512x512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
    }),
    {
      name: 'inject-csp',
      apply: 'build',
      transformIndexHtml: {
        order: 'post',
        handler: (html: string) => html.replace('<head>', `<head>\n    <meta http-equiv="Content-Security-Policy" content="${CSP}">`),
      },
    },
  ],
  test: { include: ['tests/**/*.test.ts'], environment: 'node' },
});
