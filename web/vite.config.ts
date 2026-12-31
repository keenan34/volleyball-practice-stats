import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import { VitePWA } from 'vite-plugin-pwa'

export default defineConfig({
  define: { __BUILD__: JSON.stringify(process.env.GITHUB_SHA?.slice(0, 7) ?? 'local') },
  build: {
    rollupOptions: {
      output: {
        // The PDF reader's worker ends in .mjs, which the offline cache skips and some hosts serve with the wrong type.
        assetFileNames: (file) => (file.names.some((n) => n.endsWith('.mjs')) ? 'assets/[name]-[hash].js' : 'assets/[name]-[hash][extname]'),
      },
    },
  },
  plugins: [
    react(),
    VitePWA({
      // The app registers the worker itself, so an update never interrupts a drill.
      registerType: 'prompt',
      injectRegister: false,
      manifest: {
        id: '/',
        name: 'LFC Volleyball',
        short_name: 'LFC Volleyball',
        description: 'Lake Forest College men’s volleyball practice stats, for team staff.',
        start_url: '/',
        display: 'standalone',
        background_color: '#0b0b0c',
        theme_color: '#0b0b0c',
        icons: [
          { src: '/icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: '/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any maskable' },
        ],
      },
      workbox: {
        // Only the Latin fonts are stored offline. The others load if a name needs them.
        globPatterns: ['**/*.{js,css,html,png,svg}', '**/*-latin-wght*.woff2', '**/*-latin-ext-wght*.woff2'],
        globIgnores: ['link-preview.png', 'deck-frame.html'], // Only other apps read the first. The second needs its own headers from the server.
        navigateFallback: '/index.html',
        navigateFallbackDenylist: [/^\/api\//, /^\/__\//, /^\/deck-frame/],
        cleanupOutdatedCaches: true,
        skipWaiting: false,
        clientsClaim: false,
      },
    }),
  ],
})
