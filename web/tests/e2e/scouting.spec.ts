import { expect, test, type Page } from '@playwright/test'
import { scoutingPdf } from '../fixtures/scoutingPdf'

const file = (name = 'northside.pdf', buffer = scoutingPdf()) => ({ name, mimeType: 'application/pdf', buffer })
async function load(page: Page) {
  await page.goto('/#/scouting')
  await page.locator('input[type=file]').setInputFiles(file())
  await expect(page.getByRole('heading', { name: 'Northside College' })).toBeVisible()
}

test('a report becomes a game plan and stays after a reload', async ({ page }) => {
  await load(page)
  await expect(page.getByText('2 matches (8 sets) · 1–1')).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Trap them in Rotation 6' })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Serve #10 Alpha' })).toBeVisible()
  await page.getByPlaceholder('Add a game-plan point').fill('Watch the short serve')
  await page.getByRole('button', { name: 'Add', exact: true }).click()
  await expect(page.getByText('Watch the short serve')).toBeVisible()
  // Importing the same opponent again keeps the coach's notes, even right after the page opens.
  await page.reload()
  await page.locator('input[type=file]').setInputFiles(file())
  await expect(page.getByRole('heading', { name: 'Northside College' })).toBeVisible()
  await expect(page.getByText('Watch the short serve')).toBeVisible()
})

test('the heat map counts real landings in our zones', async ({ page }) => {
  await load(page)
  await page.getByRole('button', { name: 'Heat Maps', exact: true }).click()
  const card = page.locator('.scout-court-card')
  await expect(card).toContainText('43 balls')
  await expect(card).toContainText('7 block touches left out')
  await expect(card).toContainText('Top zone: 5, back left (75%)')
  await page.getByRole('button', { name: 'Zone %' }).click()
  await expect(card.locator('svg')).toContainText('Zone 5: 30 (30 K)')
  await expect(card.locator('svg')).toContainText('Zone 2: 10 (0 K)')
  // Serves the other team passed well count too.
  await page.getByRole('button', { name: 'Serves', exact: true }).click()
  await expect(card).toContainText('20 balls')
  await expect(card).toContainText('Top zone: 1, back right (100%)')
})

test('a wrong file is explained, and removing a report asks first', async ({ page }) => {
  await page.goto('/#/scouting')
  await page.locator('input[type=file]').setInputFiles(file('broken.pdf', Buffer.from('not a pdf')))
  await expect(page.getByRole('alert')).toBeVisible()
  await load(page)
  await page.getByRole('button', { name: 'Remove', exact: true }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Cancel' }).click()
  await expect(page.getByRole('heading', { name: 'Northside College' })).toBeVisible()
  await page.getByRole('button', { name: 'Remove', exact: true }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Remove' }).click()
  await expect(page.getByRole('heading', { name: 'Drop a VolleyMetrics' })).toBeVisible()
})

test('set calls can be renamed to our own words', async ({ page }) => {
  await load(page)
  const pills = page.locator('.scout-set-pills')
  await expect(pills).toBeVisible()
  const first = (await pills.locator('b').first().textContent())!
  const rename = async (name: string) => {
    await page.getByRole('button', { name: 'Rename set calls' }).click()
    await page.getByRole('textbox', { name: first, exact: true }).fill(name)
    await page.getByRole('button', { name: 'Save names' }).click()
  }
  await rename('Shoot')
  await expect(pills.locator('b').first()).toHaveText('Shoot')
  await page.reload()
  await expect(pills.locator('b').first()).toHaveText('Shoot')
  // The heat map uses it too, and still finds the same balls.
  await page.getByRole('button', { name: 'Heat Maps', exact: true }).click()
  await page.locator('.scout-select', { hasText: 'Set call' }).locator('select').selectOption(first)
  await expect(page.getByRole('heading', { name: 'Shoot Sets' })).toBeVisible()
  await page.getByRole('button', { name: '1-Page Scout', exact: true }).click()
  await rename('')
  await expect(pills.locator('b').first()).toHaveText(first)
})
