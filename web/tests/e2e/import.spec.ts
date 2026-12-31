import { expect, test } from '@playwright/test'
import { CURRENT, OLD, OTHER, workbook } from '../fixtures/workbook'

test('pastes a roster, imports the workbook once, and reports it', async ({ page, baseURL }) => {
  const outside: string[] = []
  page.on('request', (r) => { if (!r.url().startsWith(baseURL!) && !/^(data|blob):/.test(r.url())) outside.push(r.url()) })
  await page.goto('/#/roster')
  await page.getByRole('button', { name: 'Add players' }).click()
  await page.getByLabel('Roster text').fill('4 Avery Stone\n7 Jordan Pike')
  await page.getByRole('button', { name: 'Add 2 players' }).click()
  await expect(page.getByRole('status')).toContainText('Added 2 players.')

  await page.getByRole('button', { name: 'Close' }).click()

  // A photo is shrunk on the device and appears beside the player.
  await page.getByRole('button', { name: 'Edit Avery Stone' }).click()
  const png = await page.evaluate(() => {
    const c = document.createElement('canvas')
    c.width = 600
    c.height = 900
    return c.toDataURL('image/png').split(',')[1]!
  })
  await page.getByLabel('Photo of Avery Stone').setInputFiles({ name: 'a.png', mimeType: 'image/png', buffer: Buffer.from(png, 'base64') })
  await expect(page.locator('.players img.face')).toHaveCount(1)

  await page.goto('/#/import')
  await expect(page.getByRole('heading', { name: 'Import Excel' })).toBeVisible()
  const file = { name: 'stats.xlsx', mimeType: 'application/octet-stream', buffer: Buffer.from(workbook(CURRENT, OLD, OTHER)) }
  await page.locator('input[type=file]').setInputFiles(file)
  const save = page.getByRole('button', { name: /^Import \d+ reps/ })
  // "Jo" is too short to guess, so it is matched by hand.
  await expect(page.getByRole('alert')).toContainText('left out: Jo, Jo P.')
  await page.getByRole('combobox', { name: 'Jo', exact: true }).selectOption({ label: '7 Jordan Pike' })
  await page.getByRole('combobox', { name: 'Jo P', exact: true }).selectOption({ label: '7 Jordan Pike' })
  await expect(page.getByTestId('plan')).toHaveText('5 passing reps with dates and 9 without.')
  await page.getByLabel('Date for undated stats & reps (optional)').fill('2026-10-20')
  await expect(page.getByTestId('plan')).toHaveText('14 passing reps with dates and 0 without.')
  await page.getByLabel('Date for undated stats & reps (optional)').fill('')
  await expect(page.getByTestId('plan')).toHaveText('5 passing reps with dates and 9 without.')
  await page.getByLabel('They are separate reps').check()
  await expect(save).toHaveText('Import 21 reps and other totals')
  await page.getByLabel('They are separate reps').uncheck()
  await expect(save).toHaveText('Import 14 reps and other totals')
  await save.click()
  await expect(page.getByRole('status')).toContainText('Imported 14 reps')

  await page.getByRole('link', { name: 'Analytics' }).click()
  const avery = page.locator('tbody tr', { hasText: 'Avery Stone' })
  await expect(avery).toContainText('.214')
  await expect(avery).toContainText('3–1')
  expect(await avery.locator('img').evaluate((i: HTMLImageElement) => i.naturalWidth)).toBe(240)
  await page.getByRole('link', { name: 'Passing', exact: true }).click()
  await expect(page.getByTestId('scope')).toContainText('14 reps from 1 practice and undated Excel totals.')
  await expect(page.locator('.rankings tbody tr')).toHaveCount(2)
  await page.getByRole('combobox', { name: 'Practice range' }).selectOption('dates')
  await page.getByLabel('From').fill('2026-10-01')
  await expect(page.getByTestId('scope')).toContainText('5 reps from 1 practice.')
  await expect(page.getByText('Excel reps without a date are left out')).toBeVisible()
  // Season totals have no dates, so they never pose as part of a shorter range.
  await page.getByRole('link', { name: 'Overview' }).click()
  await expect(page.locator('tbody tr', { hasText: 'Avery Stone' })).not.toContainText('.214')
  await page.getByRole('link', { name: 'Attacking' }).click()
  await expect(page.getByTestId('empty')).toContainText('without dates')
  await page.getByRole('link', { name: 'Passing', exact: true }).click()
  await page.getByRole('button', { name: 'Avery Stone #4' }).click()
  await page.getByRole('link', { name: 'Full profile' }).click()
  await expect(page.locator('.sessions tbody tr')).toHaveCount(1)
  await expect(page.getByRole('region', { name: 'Attacking' })).toContainText('6 kills and 3 errors in 14 attempts.')
  await expect(page.getByRole('region', { name: 'Short court' })).toContainText('3–1')

  await page.goto('/#/reports?view=attacking')
  await expect(page.getByRole('heading', { name: 'Attacking' })).toBeVisible()
  await expect(page.getByTestId('team-row')).toContainText('.111')
  await page.getByRole('link', { name: 'Serving' }).click()
  await expect(page.locator('.rankings tbody tr').first()).toContainText('90%')
  await page.getByRole('link', { name: 'Short court' }).click()
  await expect(page.locator('.rankings tbody tr').first()).toContainText('Avery Stone')
  await expect(page.locator('.rankings tbody tr').first()).toContainText('75%')

  // A newer workbook with more attacks only. The new date gets those, and no passing.
  await page.goto('/#/import')
  await page.locator('input[type=file]').setInputFiles({ ...file, buffer: Buffer.from(workbook(CURRENT, OLD, {
    ...OTHER, 'Attacking Stats': { ...OTHER['Attacking Stats']!, C4: 8, E4: 18, K4: 7, M4: 12 },
  })) })
  for (const name of ['Jo', 'Jo P']) await page.getByRole('combobox', { name, exact: true }).selectOption({ label: '7 Jordan Pike' })
  await page.getByLabel('Date for undated stats & reps (optional)').fill('2026-12-30')
  await expect(page.getByTestId('added')).toHaveText('This date will have 4 attacks. Everything imported before stays where it was.')
  await save.click()
  await expect(page.getByRole('status')).toContainText('Imported')
  await page.goto('/#/practices')
  const day = page.locator('a.practice', { hasText: 'Dec 30' })
  await expect(day).toContainText('4 attacks')
  await expect(day).not.toContainText('0 reps')
  await day.click()
  await expect(page.locator('tbody tr', { hasText: 'Avery Stone' })).toContainText('.500')
  await page.getByRole('link', { name: 'Passing', exact: true }).click()
  await expect(page.getByTestId('empty')).toBeVisible()

  // One Excel practice can be deleted, and the others stay. Undated totals stay out of the list, which runs chronologically.
  await page.goto('/#/practices')
  const rows = page.locator('a.practice')
  await expect(rows).toHaveCount(2)
  await expect(rows.nth(0)).toContainText('Oct 6')
  await expect(rows.nth(1)).toContainText('Dec 30')
  await expect(page.getByText('No date')).toHaveCount(0)
  await page.getByRole('button', { name: 'Delete the Wednesday, December 30, 2026 practice' }).click()
  await expect(page.getByRole('dialog')).toContainText('permanently deletes 4 attacks from this device')
  await page.getByRole('dialog').getByRole('button', { name: 'Cancel' }).click()
  await expect(day).toBeVisible()
  await page.getByRole('button', { name: 'Delete the Wednesday, December 30, 2026 practice' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Delete' }).click()
  await expect(rows).toHaveCount(1)
  await expect(day).toHaveCount(0)
  await page.reload()
  await expect(rows).toHaveCount(1)
  await page.goto('/#/reports')
  await expect(page.getByRole('combobox', { name: 'Practice range' }).locator('option')).not.toContainText(['Undated Excel reps'])
  expect(outside).toEqual([])
})

test('matches players even when the file is chosen before the roster has loaded', async ({ page }) => {
  await page.goto('/#/roster')
  await page.getByRole('button', { name: 'Add players' }).click()
  await page.getByLabel('Roster text').fill('4 Avery Stone\n7 Jordan Pike')
  await page.getByRole('button', { name: 'Add 2 players' }).click()
  await expect(page.getByRole('status')).toContainText('Added 2 players.')
  // Opens the screen and chooses the file in one step, before any saved data can arrive.
  await page.evaluate(async (bytes) => {
    const input = new Promise<HTMLInputElement>((found) => {
      const watch = new MutationObserver(() => {
        const el = document.querySelector<HTMLInputElement>('input[type=file][accept=".xlsx"]')
        if (el) { watch.disconnect(); found(el) }
      })
      watch.observe(document.body, { childList: true, subtree: true })
    })
    location.hash = '#/import'
    const el = await input
    const files = new DataTransfer()
    files.items.add(new File([new Uint8Array(bytes)], 's.xlsx'))
    el.files = files.files
    el.dispatchEvent(new Event('change', { bubbles: true }))
  }, [...workbook(CURRENT, OLD, OTHER)])
  await expect(page.getByRole('combobox', { name: 'Avery', exact: true })).toHaveValue(/.+/)
  await expect(page.getByRole('alert')).toContainText('left out: Jo, Jo P.')
})

for (const reducedMotion of ['no-preference', 'reduce'] as const) {
  test(`players move between skills with motion set to ${reducedMotion}`, async ({ page, browserName }) => {
    test.skip(browserName !== 'chromium', 'Reads Chrome’s list of running animations.')
    await page.emulateMedia({ reducedMotion })
    await page.goto('/#/roster')
  await page.getByRole('button', { name: 'Add players' }).click()
    await page.getByLabel('Roster text').fill('4 Avery Stone\n7 Jordan Pike')
    await page.getByRole('button', { name: 'Add 2 players' }).click()
    await expect(page.getByRole('status')).toContainText('Added 2 players.')
    await page.goto('/#/import')
    await expect(page.getByRole('heading', { name: 'Import Excel' })).toBeVisible()
    await page.locator('input[type=file]').setInputFiles({ name: 's.xlsx', mimeType: 'application/octet-stream', buffer: Buffer.from(workbook(CURRENT, OLD, OTHER)) })
    for (const name of ['Jo', 'Jo P']) await page.getByRole('combobox', { name, exact: true }).selectOption({ label: '7 Jordan Pike' })
    await page.getByRole('button', { name: /^Import 14 reps/ }).click()
    await expect(page.getByRole('status')).toContainText('Imported')
    await page.goto('/#/reports?view=attacking')
    await page.getByRole('button', { name: 'Court', exact: true }).click()
    await expect(page.locator('.court')).toBeVisible()
    await page.waitForTimeout(1200)
    const moving = await page.evaluate(async () => {
      const button = document.querySelector<HTMLElement>('.report-tabs a[href*=short-court]')!
      button.click()
      await new Promise((r) => setTimeout(r, 90))
      return document.getAnimations().filter((a) => (a.effect as KeyframeEffect).pseudoElement?.startsWith('::view-transition')).length
    })
    if (reducedMotion === 'reduce') expect(moving).toBe(0)
    else expect(moving).toBeGreaterThan(0)
    await expect(page.getByRole('link', { name: 'Short court' })).toHaveAttribute('aria-current', 'page')
    await expect(page.locator('.token').first()).toContainText('%')
  })
}
