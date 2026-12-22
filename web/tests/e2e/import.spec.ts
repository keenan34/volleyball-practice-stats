import { expect, test } from '@playwright/test'
import { CURRENT, OLD, OTHER, workbook } from '../fixtures/workbook'

test('pastes a roster, imports the workbook once, and reports it', async ({ page, baseURL }) => {
  const outside: string[] = []
  page.on('request', (r) => { if (!r.url().startsWith(baseURL!) && !/^(data|blob):/.test(r.url())) outside.push(r.url()) })
  await page.goto('/#/team')
  await page.getByLabel('Roster text').fill('4 Avery Stone\n7 Jordan Pike')
  await page.getByRole('button', { name: 'Add 2 players' }).click()
  await expect(page.getByRole('status')).toContainText('Added 2 players.')

  // A photo is shrunk on the device and appears beside the player.
  const png = await page.evaluate(() => {
    const c = document.createElement('canvas')
    c.width = 600
    c.height = 900
    return c.toDataURL('image/png').split(',')[1]!
  })
  await page.getByLabel('Photo of Avery Stone').setInputFiles({ name: 'a.png', mimeType: 'image/png', buffer: Buffer.from(png, 'base64') })
  await expect(page.locator('.players img.face')).toHaveCount(1)

  await page.goto('/#/import')
  const file = { name: 'stats.xlsx', mimeType: 'application/octet-stream', buffer: Buffer.from(workbook(CURRENT, OLD, OTHER)) }
  await page.locator('input[type=file]').setInputFiles(file)
  const save = page.getByRole('button', { name: /^Import \d+ reps/ })
  // "Jo" is too short to guess, so it is matched by hand.
  await expect(page.getByRole('alert')).toContainText('left out: Jo, Jo P.')
  await page.getByRole('combobox', { name: 'Jo', exact: true }).selectOption({ label: '7 Jordan Pike' })
  await page.getByRole('combobox', { name: 'Jo P', exact: true }).selectOption({ label: '7 Jordan Pike' })
  await expect(page.getByTestId('plan')).toHaveText('5 passing reps with dates and 9 without.')
  await page.getByLabel('They are separate reps').check()
  await expect(save).toHaveText('Import 21 reps and other totals')
  await page.getByLabel('They are separate reps').uncheck()
  await expect(save).toHaveText('Import 14 reps and other totals')
  await save.click()
  await expect(page.getByRole('status')).toContainText('Imported 14 reps')

  await page.getByRole('link', { name: 'Reports' }).click()
  const avery = page.locator('tbody tr', { hasText: 'Avery Stone' })
  await expect(avery).toContainText('.214')
  await expect(avery).toContainText('3–1')
  expect(await avery.locator('img').evaluate((i: HTMLImageElement) => i.naturalWidth)).toBe(240)
  await page.getByRole('link', { name: 'Passing', exact: true }).click()
  await expect(page.getByTestId('scope')).toContainText('14 reps from 1 practice and undated Excel totals,')
  await expect(page.locator('.passers-table tbody tr')).toHaveCount(2)
  await page.getByLabel('From').fill('2026-10-01')
  await expect(page.getByTestId('scope')).toContainText('5 reps from 1 practice,')
  await expect(page.getByText('Excel reps without a date are left out')).toBeVisible()
  await page.getByRole('link', { name: 'Avery Stone' }).click()
  await expect(page.locator('.sessions tbody tr')).toHaveCount(1)
  await expect(page.getByRole('region', { name: 'Attacking' })).toContainText('6 kills and 3 errors in 14 attempts.')
  await expect(page.getByRole('region', { name: 'Short court' })).toContainText('3–1')

  await page.getByRole('link', { name: 'All players' }).click()
  await expect(page.getByRole('heading', { name: 'Players' })).toBeVisible()
  await page.getByRole('link', { name: 'Attacking' }).click()
  await expect(page.getByRole('heading', { name: 'Attacking report' })).toBeVisible()
  await expect(page.getByTestId('stats-total')).toContainText('.111')
  await page.getByRole('link', { name: 'Serving' }).click()
  await expect(page.locator('.stats-table tbody tr').first()).toContainText('90%')
  await page.getByRole('link', { name: 'Short court' }).click()
  await expect(page.getByTestId('answer')).toHaveText('Best record: Avery Stone, 3–1.')
  expect(outside).toEqual([])
})
