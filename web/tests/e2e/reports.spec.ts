import { readFile } from 'node:fs/promises'
import { expect, test, type Page } from '@playwright/test'

/** Records and finishes one practice with the three demo passers. */
async function practice(page: Page, date: string, reps: [string, 'Float' | 'Topspin', number][]) {
  await page.goto('/#/new')
  await page.getByLabel('Date').fill(date)
  await expect(page.getByRole('list', { name: 'Lineup' }).getByRole('listitem').first()).toBeVisible()
  if (await page.getByRole('button', { name: 'Everyone' }).isEnabled()) await page.getByRole('button', { name: 'Everyone' }).click()
  await page.getByRole('button', { name: 'Float' }).click()
  await page.getByRole('button', { name: 'Start recording' }).click()
  for (const [i, [player, serve, grade]] of reps.entries()) {
    if (i > 0 && reps[i - 1]!.join() === [player, serve, grade].join()) await page.waitForTimeout(320) // An instant repeat counts as a bounced finger.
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
  await expect(page.locator('tbody tr')).toHaveCount(3)
  await page.getByRole('link', { name: 'Passing', exact: true }).click()

  const rows = page.locator('.rankings tbody tr')
  await expect(page.getByTestId('scope')).toContainText('7 reps from 2 practices.')
  await expect(rows.locator('th')).toContainText(['Passer 08', 'Passer 12', 'Passer 21'])
  // Nobody has 20 topspin reps yet, so nobody is ranked.
  await expect(rows.locator('.badge')).toHaveText(['Few', 'Few', 'Few', 'Few', 'Few'])

  await page.getByRole('button', { name: 'Targets' }).click()
  const dialog = page.getByRole('dialog', { name: 'Passing targets' })
  await dialog.getByLabel('Fewest reps to rate a player').fill('2')
  const topspin = dialog.getByRole('group', { name: 'Topspin average' })
  await topspin.getByLabel('Needs work below').fill('1')
  await dialog.getByRole('button', { name: 'Save targets' }).click()
  await expect(dialog.getByRole('alert')).toContainText('Enter both Topspin targets')
  await topspin.getByLabel('Strong above').fill('1.9')
  await dialog.getByRole('button', { name: 'Save targets' }).click()
  await expect(dialog.getByRole('status')).toContainText('Targets saved')
  await dialog.getByRole('button', { name: 'Close' }).click()
  await expect(page.getByRole('button', { name: 'Targets' })).toBeFocused()
  await expect(page.getByRole('button', { name: 'Passer 08, Topspin, 2.00, 2 reps, 1st of 2, strong' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Passer 12, Topspin, 0.50, 2 reps, 2nd of 2, needs work' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Passer 21, Topspin, 0.00, 1 rep, too few to rank' })).toBeVisible()

  // A number opens the counts behind it.
  await page.getByRole('button', { name: /^Passer 12, Topspin/ }).click()
  const detail = page.getByRole('dialog', { name: 'Topspin passing' })
  await expect(detail.locator('.split dd')).toHaveText(['1', '1', '0', '0'])
  await expect(detail.locator('.by-practice li')).toHaveCount(2)
  await page.keyboard.press('Escape')
  await expect(detail).toHaveCount(0)

  // The export matches the screen.
  await page.evaluate(() => { Object.defineProperty(navigator, 'canShare', { value: undefined }) })
  const download = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Export' }).click()
  const csv = (await readFile(await (await download).path(), 'utf8')).trim().split('\r\n').slice(1).map((l) => l.split(','))
  expect(csv).toHaveLength(12)
  expect(csv.reduce((n, r) => n + Number(r[11]), 0)).toBe(7)

  // The range follows into the player page and back.
  const range = page.getByRole('combobox', { name: 'Practice range' })
  await range.selectOption('dates')
  await page.getByLabel('From').fill('2026-10-02')
  await expect(page.getByTestId('scope')).toContainText('3 reps from 1 practice.')
  await page.getByRole('button', { name: 'Passer 12 #12' }).click()
  await page.getByRole('link', { name: 'Full profile' }).click()
  await expect(page.getByRole('heading', { name: 'Passer 12' })).toBeVisible()
  const card = page.getByRole('region', { name: 'Topspin' })
  await expect(card).toContainText('0.00')
  await expect(card).toContainText('1 rep, 50% of the group’s')
  await expect(page.locator('.sessions tbody tr')).toHaveCount(1)
  await page.getByRole('button', { name: 'Show all practices' }).click()
  await expect(page.locator('.sessions tbody tr')).toHaveCount(2)
  await expect(card).toContainText('0.50')
  await expect(card).toContainText('0.50 below all passers combined.')
  await page.getByRole('link', { name: 'Passing report' }).click()
  // Both pages have a Serve filter, so wait for the report before using it.
  await expect(page.getByRole('heading', { name: 'Player analytics' })).toBeVisible()

  await page.getByRole('combobox', { name: 'Serve' }).selectOption('float')
  await expect(page.getByTestId('scope')).toContainText('2 reps from 2 practices.')
  await expect(rows.locator('th')).toContainText(['Passer 08', 'Passer 12', 'Passer 21'])
  await range.selectOption('dates')
  await page.getByLabel('To', { exact: true }).fill('2026-01-01')
  await expect(page.getByText('No finished practice matches this range.')).toBeVisible()
})

test('explains an empty report', async ({ page }) => {
  await page.goto('/#/reports')
  await expect(page.getByText('Finish a practice and its reps appear here.')).toBeVisible()
  // The filters must also fit a phone.
  await page.setViewportSize({ width: 390, height: 844 })
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
})
