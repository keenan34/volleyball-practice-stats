import { readFile } from 'node:fs/promises'
import { expect, test, type Page } from '@playwright/test'

/** Records and finishes one practice with the three demo passers. */
async function practice(page: Page, date: string, reps: [string, 'Float' | 'Topspin', number][]) {
  await page.goto('/#/new')
  await page.getByLabel('Date').fill(date)
  await page.getByRole('button', { name: 'Float' }).click()
  await page.getByRole('button', { name: 'Start recording' }).click()
  for (const [player, serve, grade] of reps) {
    await page.getByRole('group', { name: 'Serve type' }).getByRole('button', { name: serve }).click()
    await page.getByRole('button', { name: `${player} grade ${grade}`, exact: true }).click()
  }
  await expect(page.getByTestId('save-state')).toHaveText('Saved on this device')
  await page.getByRole('button', { name: 'Review' }).click()
  await page.getByRole('button', { name: 'Finish practice' }).click()
  await page.getByRole('button', { name: 'Finish', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Practice report' })).toBeVisible()
}

test('answers who needs topspin reps, with evidence, filters and a player page', async ({ page }) => {
  await practice(page, '2026-10-01', [
    ['Passer 08', 'Float', 3], ['Passer 08', 'Topspin', 2], ['Passer 08', 'Topspin', 2], ['Passer 12', 'Topspin', 1],
  ])
  await practice(page, '2026-10-08', [['Passer 12', 'Topspin', 0], ['Passer 12', 'Float', 2], ['Passer 21', 'Topspin', 0]])
  await page.goto('/#/')
  await page.getByRole('link', { name: 'Reports' }).click()
  await expect(page.locator('tbody tr')).toHaveCount(3)
  await page.getByRole('link', { name: 'Passing', exact: true }).click()

  const rows = page.locator('.passers-table tbody tr')
  await expect(page.getByTestId('scope')).toContainText('7 reps from 2 practices,')
  await expect(rows.locator('th')).toContainText(['Passer 08', 'Passer 12', 'Passer 21'])
  await expect(page.getByTestId('answer')).toContainText('No passer has 20 topspin reps yet')
  await expect(rows.first()).toContainText('Limited evidence')

  await page.getByLabel('Fewest reps to rate a player').fill('2')
  const topspin = page.getByRole('group', { name: 'Topspin average' })
  await topspin.getByLabel('Needs work below').fill('1')
  await page.getByRole('button', { name: 'Save targets' }).click()
  await expect(page.getByRole('alert')).toContainText('Enter both Topspin targets')
  await topspin.getByLabel('Strong above').fill('1.9')
  await page.getByRole('button', { name: 'Save targets' }).click()
  await expect(page.getByTestId('answer')).toHaveText(/^Best on topspin: Passer 08, \d\.\d\d\. Lowest: Passer 12, 0\.50 over 2 reps\.$/)
  await expect(rows.nth(1)).toContainText('Needs work')
  await expect(rows.nth(0)).toContainText('Strong')
  await expect(rows.nth(2)).toContainText('Limited evidence')

  // The export matches the screen.
  await page.evaluate(() => { Object.defineProperty(navigator, 'canShare', { value: undefined }) })
  const download = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Export summary' }).click()
  const csv = (await readFile(await (await download).path(), 'utf8')).trim().split('\r\n').slice(1).map((l) => l.split(','))
  expect(csv).toHaveLength(12)
  expect(csv.reduce((n, r) => n + Number(r[11]), 0)).toBe(7)

  // Filters follow into the player page and back.
  await page.getByLabel('From').fill('2026-10-02')
  await expect(page.getByTestId('scope')).toContainText('3 reps from 1 practice,')
  await page.getByRole('link', { name: 'Passer 12' }).click()
  await expect(page.getByRole('heading', { name: 'Passer 12' })).toBeVisible()
  const card = page.getByRole('region', { name: 'Topspin' })
  await expect(card).toContainText('0.00')
  await expect(card).toContainText('1 rep, 50% of the group’s')
  await expect(page.locator('.sessions tbody tr')).toHaveCount(1)
  await page.getByRole('button', { name: 'Clear filters' }).click()
  await expect(page.locator('.sessions tbody tr')).toHaveCount(2)
  await expect(card).toContainText('0.50')
  await expect(card).toContainText('0.50 below all passers combined.')
  await page.getByRole('link', { name: 'Passing report' }).click()
  // Both pages have a Serve filter, so wait for the report before using it.
  await expect(page.getByRole('heading', { name: 'Passing report' })).toBeVisible()

  await page.getByRole('combobox', { name: 'Serve' }).selectOption('float')
  await expect(page.getByTestId('scope')).toContainText('2 reps from 2 practices, best float average first')
  await expect(rows.locator('th')).toContainText(['Passer 08', 'Passer 12', 'Passer 21'])
  await page.getByLabel('To', { exact: true }).fill('2026-01-01')
  await expect(page.getByText('No finished practice matches these filters.')).toBeVisible()
})

test('explains an empty report', async ({ page }) => {
  await page.goto('/#/reports')
  await expect(page.getByText('Finish a practice and its reps appear here.')).toBeVisible()
  // The filters must also fit a phone.
  await page.setViewportSize({ width: 390, height: 844 })
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
})
