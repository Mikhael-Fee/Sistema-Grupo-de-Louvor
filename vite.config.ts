import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig({
  // These modules load only after choosing a PDF. Include both realms up
  // front so Vite does not re-optimize and reload an open editor at that point.
  optimizeDeps: { include: ['pdfjs-dist/legacy/build/pdf.mjs', 'pdfjs-dist/legacy/build/pdf.worker.mjs'] },
  worker: { format: 'es' },
  build: { rollupOptions: { output: { manualChunks: { supabase: ['@supabase/supabase-js'] } } } },
  plugins: [
    react(),
    VitePWA({
      // The global coordinator registers an absolute URL on every route. Workers
      // activate immediately; each tab reloads only after its own editing guards.
      injectRegister: null,
      registerType: 'autoUpdate',
      scope: '/',
      includeAssets: ['icon.svg', 'pwa-192.png', 'pwa-512.png', 'pwa-maskable-512.png', 'badge-96.png', 'apple-touch-icon.png'],
      manifest: {
        name: 'Candeia — Ministério de Louvor',
        short_name: 'Candeia',
        description: 'Cultos, escalas e repertórios do seu ministério.',
        lang: 'pt-BR',
        theme_color: '#171717',
        background_color: '#faf9f6',
        display: 'standalone',
        start_url: '/',
        scope: '/',
        shortcuts: [
          { name: 'Cultos', url: '/cultos', icons: [{ src: '/pwa-192.png', sizes: '192x192', type: 'image/png' }] },
          { name: 'Músicas', url: '/musicas', icons: [{ src: '/pwa-192.png', sizes: '192x192', type: 'image/png' }] },
        ],
        icons: [
          { src: '/pwa-192.png', sizes: '192x192', type: 'image/png' },
          { src: '/pwa-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
          { src: '/pwa-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        importScripts: ['/push-sw.js'],
        globPatterns: ['**/*.{js,css,html,png,svg,woff2}'],
        globIgnores: ['downloads/**', '**/pdf-*.js', '**/pdf.worker-*.js', '**/cifra-pdf-worker-*.js'],
        navigateFallbackDenylist: [/^\/auth\//, /^\/downloads\//],
        cleanupOutdatedCaches: true,
      },
    }),
  ],
  test: { include: ['src/**/*.test.ts', 'tests/*.test.ts'], environment: 'node' },
} as Parameters<typeof defineConfig>[0]);
