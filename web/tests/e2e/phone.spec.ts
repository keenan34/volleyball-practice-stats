import { expect, test, type Page } from '@playwright/test'
import { CURRENT, OLD, OTHER, workbook } from '../fixtures/workbook'

test.use({ viewport: { width: 360, height: 740 } })

/** Nothing may be off the side of a phone, and every main control must be big enough to tap. */
async function fits(page: Page, screen: string) {
  const found = await page.evaluate(() => ({
    page: document.documentElement.scrollWidth - innerWidth,
    sideways: [...document.querySelectorAll('.report-tabs, .phone-list, .lanes, dialog')].filter((e) => e.scrollWidth > e.clientWidth + 1).map((e) => e.className),
    small: [...document.querySelectorAll('button, nav a')].filter((e) => {
      const r = e.getBoundingClientRect()
      return r.width > 0 && (r.height < 40 || r.width < 40)
    }).map((e) => e.textContent),
  }))
  expect(found, screen).toEqual({ page: 0, sideways: [], small: [] })
}

test('every screen fits a phone', async ({ page }) => {
  await page.goto('/#/roster')
  await page.getByRole('button', { name: 'Add players' }).click()
  await page.getByLabel('Roster text').fill('4 Avery Stonebridge-Hall\n7 Jordan Pike')
  await page.getByRole('button', { name: 'Add 2 players' }).click()
  await expect(page.getByRole('status')).toContainText('Added 2 players')
  await fits(page, 'add players')
  await page.getByRole('button', { name: 'Close' }).click()
  await fits(page, 'roster')

  await page.goto('/#/import')
  await expect(page.getByRole('heading', { name: 'Import Excel' })).toBeVisible()
  await page.locator('input[type=file]').setInputFiles({ name: 's.xlsx', mimeType: 'application/octet-stream', buffer: Buffer.from(workbook(CURRENT, OLD, OTHER)) })
  for (const name of ['Jo', 'Jo P']) await page.getByRole('combobox', { name, exact: true }).selectOption({ label: '7 Jordan Pike' })
  await fits(page, 'import')
  await page.getByRole('button', { name: /^Import 14 reps/ }).click()
  await expect(page.getByRole('status')).toContainText('Imported')

  await page.goto('/#/new')
  await page.getByRole('button', { name: 'Jordan Pike', exact: true }).click()
  await page.getByRole('button', { name: 'Jordan Pike', exact: true }).click()
  await fits(page, 'new practice')
  await page.getByRole('button', { name: 'Float' }).click()
  await page.getByRole('button', { name: 'Start recording' }).click()
  await page.getByRole('button', { name: 'Jordan Pike grade 3' }).click()
  await expect(page.getByTestId('save-state')).toHaveText('Saved on this device')
  await expect(page.getByText('Pike', { exact: true })).toBeVisible()
  await fits(page, 'recording')
  await page.getByRole('button', { name: 'Fix a rep' }).click()
  await fits(page, 'rep log')
  await page.getByRole('button', { name: 'Review' }).click()
  await page.getByRole('button', { name: 'Finish practice' }).click()
  await page.getByRole('button', { name: 'Finish', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Practice report' })).toBeVisible()
  await fits(page, 'practice report')

  for (const view of ['players', 'passing', 'attacking', 'serving', 'short-court']) {
    await page.goto(`/#/reports?view=${view}`)
    await expect(page.locator('.phone-list li').first()).toBeVisible()
    await fits(page, view)
  }
  await page.getByRole('button', { name: /^Avery Stonebridge-Hall #4/ }).click()
  await fits(page, 'player sheet')
  await page.getByRole('link', { name: 'Full profile' }).click()
  await expect(page.getByRole('heading', { name: 'By practice' })).toBeVisible()
  await fits(page, 'player')
  await page.getByRole('link', { name: 'Compare with a teammate' }).click()
  await expect(page.locator('.duels li').first()).toBeVisible()
  await fits(page, 'compare')
  for (const [path, heading] of [['practices', 'Finished practices'], ['backup', 'Backup'], ['team', 'Account']] as const) {
    await page.goto(`/#/${path}`)
    await expect(page.getByRole('heading', { name: heading, exact: true })).toBeVisible()
    await fits(page, heading)
  }
})
