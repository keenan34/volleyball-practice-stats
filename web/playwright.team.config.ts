import { defineConfig, devices } from '@playwright/test'

/** Two signed-in devices against the Firebase emulators. Run through `firebase emulators:exec`. */
export default defineConfig({
  testDir: 'tests/e2e',
  testMatch: '**/team.spec.ts',
  forbidOnly: !!process.env.CI,
  workers: 1, // The tests share one emulated database.
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : 'list',
  use: {
    ...devices['Desktop Chrome'], viewport: { width: 1024, height: 768 }, channel: 'chrome',
    baseURL: 'http://localhost:4174', trace: 'retain-on-failure',
  },
  webServer: {
    command: 'npm run preview -- --outDir dist-emulator --port 4174 --strictPort',
    url: 'http://localhost:4174',
    reuseExistingServer: false,
  },
})
