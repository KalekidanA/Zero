/// <reference types="vitest/config" />
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { VitePWA } from 'vite-plugin-pwa';

// GitHub Pages project site: https://kalekidana.github.io/Zero/ (path is case-sensitive).
// With a custom subdomain (PLAN.md 6.3) the app lives at the root: the deploy workflow passes
// ZERO_BASE=/ from the repo variable of the same name. Must start and end with '/'.
const base = process.env.ZERO_BASE || '/Zero/';
if (!/^\/(.*\/)?$/.test(base)) throw new Error(`ZERO_BASE must start and end with '/': ${base}`);

export default defineConfig({
  base,
  plugins: [
    react(),
    tailwindcss(),
    VitePWA({
      registerType: 'prompt',
      includeAssets: ['icon.svg', 'apple-touch-icon.png'],
      manifest: {
        name: 'Zero',
        short_name: 'Zero',
        description: 'Private, on-device debt and cash-flow tracker.',
        start_url: base,
        scope: base,
        display: 'standalone',
        background_color: '#f9fafb',
        theme_color: '#111827',
        icons: [
          { src: 'icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
          // The ring sits inside the 80% safe zone, so the same art works as a maskable icon.
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
          { src: 'icon.svg', sizes: 'any', type: 'image/svg+xml', purpose: 'any' },
        ],
      },
      workbox: { globPatterns: ['**/*.{js,css,html,svg,png,webmanifest}'] },
    }),
  ],
  test: {
    include: ['src/**/*.test.ts'],
    environment: 'node',
  },
});
