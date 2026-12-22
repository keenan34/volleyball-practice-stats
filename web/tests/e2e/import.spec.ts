import { expect, test } from '@playwright/test'
import { workbook } from '../fixtures/workbook'

test('pastes a roster, imports the workbook once, and reports it', async ({ page, baseURL }) => {
  const outside: string[] = []
  page.on('request', (r) => { if (!r.url().startsWith(baseURL!) && !/^(data|blob):/.test(r.url())) outside.push(r.url()) })
  await page.goto('/#/roster')
  await page.getByLabel('Roster text').fill('4 Avery Stone\n7 Jordan Pike')
  await page.getByRole('button', { name: 'Add 2 players' }).click()
  await expect(page.getByRole('status')).toContainText('Added 2 players.')

  await page.goto('/#/import')
  const file = { name: 'stats.xlsx', mimeType: 'application/octet-stream', buffer: Buffer.from(workbook()) }
  await page.locator('input[type=file]').setInputFiles(file)
  const save = page.getByRole('button', { name: /^Import \d+ reps/ })
  // "Jo" is too short to guess, so it is matched by hand.
  await expect(page.getByRole('alert')).toContainText('left out: Jo.')
  await page.getByRole('combobox', { name: 'Jo', exact: true }).selectOption({ label: '7 Jordan Pike' })
  await expect(page.getByTestId('plan')).toHaveText('5 reps with dates and 9 without.')
  await page.getByLabel('They are separate reps').check()
  await expect(save).toHaveText('Import 21 reps')
  await page.getByLabel('They are separate reps').uncheck()
  await expect(save).toHaveText('Import 14 reps')
  await save.click()
  await expect(page.getByRole('status')).toContainText('Imported 14 reps')

  await page.getByRole('link', { name: 'Reports' }).click()
  await expect(page.getByTestId('scope')).toContainText('14 reps from 1 practice and undated Excel totals,')
  await expect(page.locator('.passers-table tbody tr')).toHaveCount(2)
  await page.getByLabel('From').fill('2026-10-01')
  await expect(page.getByTestId('scope')).toContainText('5 reps from 1 practice,')
  await expect(page.getByText('Excel reps without a date are left out')).toBeVisible()
  await page.getByRole('link', { name: 'Avery Stone' }).click()
  await expect(page.locator('.sessions tbody tr')).toHaveCount(1)
  expect(outside).toEqual([])
})
