import { readFile } from 'node:fs/promises'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { extname, join, normalize } from 'node:path'
import { expect, test } from '@playwright/test'

// Serves the build and can pretend a new version was deployed.
const DIST = join(process.cwd(), 'dist')
const TYPES: Record<string, string> = {
  '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png',
  '.woff2': 'font/woff2', '.webmanifest': 'application/manifest+json',
}
let server: Server
let url: string
let release = 1

test.beforeEach(async () => {
  release = 1
  server = createServer(async (req, res) => {
    const path = normalize(new URL(req.url ?? '/', 'http://x').pathname)
    const file = path.length <= 1 ? 'index.html' : path
    try {
      let body: Buffer | string = await readFile(join(DIST, file))
      if (file.endsWith('sw.js')) body = `${body.toString()}\n// release ${release}`
      res.writeHead(200, { 'Content-Type': TYPES[extname(file)] ?? 'text/plain', 'Cache-Control': 'no-cache' }).end(body)
    } catch {
      res.writeHead(404).end()
    }
  })
  await new Promise<void>((done) => server.listen(0, 'localhost', done))
  url = `http://localhost:${(server.address() as AddressInfo).port}/`
})
test.afterEach(() => {
  server.closeAllConnections()
  server.close()
})

for (const when of ['during the first visit', 'while the drill is open', 'before the app is reopened'] as const) {
  test(`an update released ${when} waits for the coach @offline`, async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem('lfc-local-only', '1'))
    await page.goto(url)
    await expect(page.locator('#app-menu')).toContainText('Ready to use offline')
    await page.goto(`${url}#/new`)
    await page.getByRole('button', { name: 'Float' }).click()
    await page.getByRole('button', { name: 'Start recording' }).click()
    await page.getByRole('button', { name: 'Passer 08 grade 3' }).click()
    await expect(page.getByTestId('save-state')).toHaveText('Saved on this device')

    // After a reload the page is under offline control, as in normal use.
    if (when === 'while the drill is open') await page.reload()
    release = 2
    if (when === 'before the app is reopened') await page.reload()
    await expect.poll(() => page.evaluate(async () => {
      const registration = await navigator.serviceWorker.getRegistration()
      if (!registration?.waiting) await registration?.update()
      return (registration?.waiting ?? registration?.active)?.state
    }), { timeout: 10_000 }).toBe(when === 'during the first visit' ? 'activated' : 'installed')
    await page.getByRole('button', { name: 'Passer 12 grade 1' }).click()
    await expect(page.getByTestId('last-entry')).toHaveText('Passer 12 / Float / 1')
    await expect(page.getByText('A new version is ready')).toHaveCount(0)

    await page.getByRole('button', { name: 'Review' }).click()
    await page.evaluate(() => Object.assign(window, { beforeUpdate: true }))
    await page.getByRole('button', { name: 'Update now' }).click({ timeout: 5000 })
    await expect.poll(() => page.evaluate(() => 'beforeUpdate' in window).catch(() => true)).toBe(false)
    await expect(page.getByText('A new version is ready')).toHaveCount(0)
    await expect(page.getByTestId('team-total')).toContainText('2')
    expect(await page.evaluate(async () => !!(await navigator.serviceWorker.getRegistration())?.waiting)).toBe(false)
  })
}
