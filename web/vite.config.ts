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
        name: 'Practice Stats',
        short_name: 'Pass Stats',
        description: 'Courtside volleyball passing stats, saved on your device.',
        start_url: '/',
        display: 'standalone',
        background_color: '#ebf0f7',
        theme_color: '#172230',
        icons: [
          { src: '/icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: '/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any maskable' },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,png,woff2}'],
        navigateFallback: '/index.html',
        navigateFallbackDenylist: [/^\/api\//],
        cleanupOutdatedCaches: true,
        skipWaiting: false,
        clientsClaim: false,
      },
    }),
  ],
})
