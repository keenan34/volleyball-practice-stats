import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import { VitePWA } from 'vite-plugin-pwa'

export default defineConfig({
  define: { __BUILD__: JSON.stringify(process.env.GITHUB_SHA?.slice(0, 7) ?? 'local') },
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
        description: 'Volleyball practice stats, recorded courtside and saved on your device.',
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
        globPatterns: ['**/*.{js,css,html,png}', '**/*-latin-wght*.woff2', '**/*-latin-ext-wght*.woff2'],
        navigateFallback: '/index.html',
        navigateFallbackDenylist: [/^\/api\//, /^\/__\//],
        cleanupOutdatedCaches: true,
        skipWaiting: false,
        clientsClaim: false,
      },
    }),
  ],
})
