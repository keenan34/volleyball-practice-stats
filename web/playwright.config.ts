import { defineConfig, devices } from '@playwright/test'

const landscape = { viewport: { width: 1024, height: 768 }, hasTouch: true }

export default defineConfig({
  testDir: 'tests/e2e',
  testIgnore: '**/team.spec.ts', // Needs the Firebase emulators. See playwright.team.config.ts.
  fullyParallel: true, // Every test has its own browser storage.
  forbidOnly: !!process.env.CI,
  retries: 0,
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : 'list',
  use: { baseURL: 'http://localhost:4173', trace: 'retain-on-failure', acceptDownloads: true,
    // These tests use the app without signing in.
    storageState: { cookies: [], origins: [{ origin: 'http://localhost:4173', localStorage: [{ name: 'lfc-local-only', value: '1' }] }] },
  },
  webServer: {
    command: 'npm run preview -- --port 4173 --strictPort',
    url: 'http://localhost:4173',
    reuseExistingServer: false,
  },
  projects: [
    {
      name: 'chrome',
      // Locally use installed Chrome; CI installs Playwright's own browsers.
      use: { ...devices['Desktop Chrome'], ...landscape, channel: process.env.CI ? undefined : 'chrome' },
    },
    ...(process.env.CI
      ? [{ name: 'firefox', use: { ...devices['Desktop Firefox'], ...landscape }, grepInvert: /@offline/ },
        { name: 'webkit-ipad', use: { ...devices['iPad (gen 7) landscape'] }, grepInvert: /@offline/ }]
      : []),
  ],
})
