import { readFile } from 'node:fs/promises'
import { expect, test, type Page } from '@playwright/test'

let last = ''
const tap = async (page: Page, player: string, grade: number) => {
  const name = `${player} grade ${grade}`
  if (name === last) await page.waitForTimeout(320) // An instant repeat counts as a bounced finger.
  last = name
  await page.getByRole('button', { name, exact: true }).click()
}
const saved = (page: Page) => expect(page.getByTestId('save-state')).toHaveText('Saved on this device')
const serve = (page: Page, name: string) => page.getByRole('group', { name: 'Serve type' }).getByRole('button', { name }).click()

async function start(page: Page, extraPlayers = 0) {
  await page.goto('/')
  await page.getByRole('link', { name: 'New practice' }).click()
  await expect(page.getByRole('list', { name: 'Lineup' }).getByRole('listitem')).toHaveCount(3)
  for (let i = 1; i <= extraPlayers; i++) {
    await page.getByLabel('Player name').fill(`Demo ${i}`)
    await page.getByRole('button', { name: 'Add player' }).click()
    await expect(page.getByRole('list', { name: 'Lineup' }).getByText(`Demo ${i}`, { exact: true })).toBeVisible()
  }
  await serve(page, 'Float')
  await page.getByRole('button', { name: 'Start recording' }).click()
  await expect(page.getByTestId('last-entry')).toHaveText('No reps yet')
}

test('records, undoes, survives reload, finishes and exports', async ({ page }) => {
  await start(page)
  await tap(page, 'Passer 08', 3)
  await tap(page, 'Passer 08', 3)
  await tap(page, 'Passer 12', 0)
  await serve(page, 'Topspin')
  await tap(page, 'Passer 08', 2)
  await tap(page, 'Passer 12', 1)
  await expect(page.getByTestId('last-entry')).toHaveText('Passer 12 / Topspin / 1')
  await page.getByRole('button', { name: 'Undo' }).click()
  await expect(page.getByTestId('last-entry')).toHaveText('Removed Passer 12 / Topspin / 1')
  await saved(page)

  await page.reload()
  await expect(page.getByRole('button', { name: 'Topspin' })).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByTestId('last-entry')).toHaveText('Passer 08 / Topspin / 2')

  await page.getByRole('button', { name: 'Review' }).click()
  await expect(page.getByTestId('team-total')).toHaveText('All serves2.004101225.0%75.0%')
  await page.getByRole('button', { name: 'Finish practice' }).click()
  await page.getByRole('button', { name: 'Finish', exact: true }).click()
  await expect(page.getByRole('heading', { name: /Practice report/ })).toBeVisible()

  const download = page.waitForEvent('download')
  await page.evaluate(() => { Object.defineProperty(navigator, 'canShare', { value: undefined }) })
  await page.getByRole('button', { name: 'Export reps' }).click()
  const file = await download
  expect(file.suggestedFilename()).toMatch(/^serve-receive-reps_\d{4}-\d{2}-\d{2}_[\w-]{36}_\w+\.csv$/)
  const lines = (await readFile(await file.path(), 'utf8')).trim().split('\r\n')
  expect(lines).toHaveLength(5)

  await page.getByRole('link', { name: 'Practices', exact: true }).click()
  await expect(page.getByText('View report')).toHaveCount(1)
  await expect(page.getByText('Resume')).toHaveCount(0)
  await expect(page.getByRole('link', { name: 'New practice' })).toBeVisible()
})

test('follows the seven-step example in PLAN.md section 6', async ({ page }) => {
  await start(page)
  const total = page.getByTestId('team-total')
  // 1 and 2: five reps across both serve types.
  await tap(page, 'Passer 08', 3)
  await tap(page, 'Passer 08', 3)
  await tap(page, 'Passer 12', 0)
  await serve(page, 'Topspin')
  await tap(page, 'Passer 08', 2)
  await tap(page, 'Passer 12', 1)
  // 3: undo the last rep.
  await page.getByRole('button', { name: 'Undo' }).click()
  // 4: correct the float 0 to a float 1.
  await page.getByRole('button', { name: 'Fix a rep' }).click()
  const log = page.getByRole('complementary', { name: 'Rep log' })
  await expect(log.locator('.rep')).toHaveCount(5)
  await log.locator('.rep').nth(2).click()
  await log.getByRole('group', { name: 'Correct grade' }).getByRole('button', { name: '1' }).click()
  await log.getByRole('button', { name: 'Save change' }).click()
  await expect(log.getByText('Float, edited')).toHaveCount(1)
  await expect(log.getByText('Topspin, removed')).toHaveCount(1)
  await log.locator('.rep').nth(2).click()
  await expect(log.getByRole('list', { name: 'History' })).toContainText('0 changed to 1')
  await saved(page)
  // 5: everything returns after a reload. (Offline reload is tested below.)
  await page.reload()
  await expect(page.getByRole('button', { name: 'Topspin' })).toHaveAttribute('aria-pressed', 'true')
  await page.getByRole('button', { name: 'Review' }).click()
  await expect(total).toHaveText('All serves2.25401120.0%75.0%')
  await expect(page.getByText('The team averages 0.33 lower on topspin than on float.')).toBeVisible()
  // 7: a second drill keeps its own total.
  await page.getByRole('link', { name: 'Add a drill' }).click()
  await page.getByLabel('Drill name').fill('Second drill')
  await serve(page, 'Float')
  await page.getByRole('button', { name: 'Start recording' }).click()
  await tap(page, 'Passer 12', 2)
  await saved(page)
  await page.getByRole('button', { name: 'Review' }).click()
  await expect(page.getByTestId('practice-total')).toHaveText('5 reps across 2 drills')
  await expect(total.nth(0)).toContainText('2.254')
  await expect(total.nth(1)).toContainText('2.001')
  await page.getByRole('button', { name: 'Finish practice' }).click()
  await page.getByRole('button', { name: 'Finish', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Practice report' })).toBeVisible()
  await page.evaluate(() => { Object.defineProperty(navigator, 'canShare', { value: undefined }) })
  const download = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Export reps' }).click()
  const rows = (await readFile(await (await download).path(), 'utf8')).trim().split('\r\n').slice(1)
  expect(rows).toHaveLength(5)
  expect(new Set(rows.map((r) => r.split(',').at(-1))).size).toBe(5)

  // A finished practice can be reopened to fix a rep.
  await page.getByRole('button', { name: 'Reopen practice' }).click()
  await page.getByRole('region', { name: 'Serve receive' }).getByRole('link', { name: 'Fix a rep' }).click()
  await log.locator('.rep').first().click()
  await log.getByRole('button', { name: 'Restore this rep' }).click()
  await expect(page.getByTestId('last-entry')).toHaveText('Passer 12 / Topspin / 1')
})

test('fixes a forgotten serve switch in one action', async ({ page }) => {
  await start(page)
  for (const grade of [3, 2, 1]) await tap(page, 'Passer 08', grade)
  await page.getByRole('button', { name: 'Fix a rep' }).click()
  await page.getByRole('button', { name: 'More reps' }).click()
  await page.getByRole('button', { name: 'Change last 2 reps to Topspin' }).click()
  await expect(page.locator('.rep-name > span')).toHaveText(['Topspin, edited', 'Topspin, edited', 'Float'])
  await expect(page.getByRole('group', { name: 'Serve type', exact: true }).getByRole('button', { name: 'Topspin' })).toHaveAttribute('aria-pressed', 'true')
  await saved(page)
})

test('backs up, then restores onto a new device', async ({ page, browser }) => {
  await start(page)
  await tap(page, 'Passer 08', 3)
  await tap(page, 'Passer 12', 1)
  await saved(page)
  await page.goto('/#/backup')
  await page.evaluate(() => { Object.defineProperty(navigator, 'canShare', { value: undefined }) })
  const download = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Back up everything' }).click()
  const buffer = await readFile(await (await download).path())

  const other = await (await browser.newContext()).newPage()
  await other.goto(new URL('/#/backup', page.url()).href)
  const upload = (contents: Buffer) =>
    other.getByLabel('Choose backup file').setInputFiles({ name: 'b.json', mimeType: 'application/json', buffer: contents })
  await upload(Buffer.from('{"format":"other"}'))
  await expect(other.getByRole('alert')).toContainText('not a practice stats backup')
  await upload(buffer)
  await expect(other.getByText('1 practice, 2 reps and 3 players')).toBeVisible()
  await other.getByRole('button', { name: 'Restore this backup' }).click()
  await expect(other.getByText('Added 1 practice.')).toBeVisible()
  await other.getByRole('link', { name: 'Practices', exact: true }).click()
  await other.getByRole('main').getByText('Resume').click()
  await expect(other.getByTestId('last-entry')).toHaveText('Passer 12 / Float / 1')
  await other.context().close()
})

test('discards a practice only after confirmation', async ({ page }) => {
  await start(page)
  await tap(page, 'Passer 08', 3)
  await saved(page)
  await page.getByRole('button', { name: 'Review' }).click()
  await page.getByRole('button', { name: 'Discard this practice' }).click()
  await expect(page.getByText('permanently deletes 1 rep')).toBeVisible()
  await page.getByRole('button', { name: 'Cancel' }).click()
  await expect(page.getByTestId('team-total')).toBeVisible()
  await page.getByRole('button', { name: 'Discard this practice' }).click()
  await page.getByRole('button', { name: 'Discard', exact: true }).click()
  await expect(page.getByText('None yet')).toBeVisible()
  await expect(page.getByText('Resume')).toHaveCount(0)
})

test('deletes a finished practice only after confirmation', async ({ page }) => {
  await start(page)
  await tap(page, 'Passer 08', 3)
  await saved(page)
  await page.getByRole('button', { name: 'Review' }).click()
  await page.getByRole('button', { name: 'Finish practice' }).click()
  await page.getByRole('button', { name: 'Finish', exact: true }).click()
  await page.getByRole('button', { name: 'Delete this practice' }).click()
  await expect(page.getByText('permanently deletes 1 rep')).toBeVisible()
  await page.getByRole('button', { name: 'Cancel' }).click()
  await expect(page.getByTestId('team-total')).toBeVisible()
  await page.getByRole('button', { name: 'Delete this practice' }).click()
  await page.getByRole('button', { name: 'Delete', exact: true }).click()
  await expect(page.getByText('None yet')).toBeVisible()
  await page.reload()
  await expect(page.getByText('None yet')).toBeVisible()
})

test('requires a serve type', async ({ page }) => {
  await page.goto('/#/new')
  await page.getByRole('button', { name: 'Start recording' }).click()
  await expect(page.getByRole('alert')).toContainText('Choose Float or Topspin')
})

test('fits ten passers with large targets and no scrolling', async ({ page }) => {
  await start(page, 7)
  const buttons = page.locator('.grade')
  await expect(buttons).toHaveCount(40)
  for (const box of await Promise.all((await buttons.all()).map((b) => b.boundingBox()))) {
    expect(box!.height).toBeGreaterThanOrEqual(48)
    expect(box!.width).toBeGreaterThanOrEqual(48)
  }
  expect(await page.locator('.grid').evaluate((e) => e.scrollHeight - e.clientHeight)).toBeLessThanOrEqual(1)
  await page.screenshot({ path: 'test-results/live-ten.png' })
})

test('lets only one tab record', async ({ page, context }) => {
  await start(page)
  await tap(page, 'Passer 08', 3)
  await saved(page)
  const second = await context.newPage()
  await second.goto(page.url())
  await expect(second.getByText('is open in another tab')).toBeVisible()
  await page.close()
  await expect(second.getByTestId('last-entry')).toHaveText('Passer 08 / Float / 3')
})

test('warns about a failed write and saves it on retry', async ({ page }) => {
  await start(page)
  await page.evaluate(() => {
    const original = IDBObjectStore.prototype.add
    Object.assign(window, { heal: () => { IDBObjectStore.prototype.add = original } })
    IDBObjectStore.prototype.add = () => { throw new DOMException('Test failure', 'QuotaExceededError') }
  })
  await tap(page, 'Passer 08', 3)
  await expect(page.getByTestId('save-state')).toContainText('1 change NOT saved')
  await page.getByRole('button', { name: 'Review' }).click()
  await expect(page.getByTestId('save-state')).toContainText('Save before leaving')
  await page.evaluate(() => (window as unknown as { heal(): void }).heal())
  await page.getByRole('button', { name: 'Retry' }).click()
  await saved(page)
})

test('reopens offline with saved reps @offline', async ({ page, context }) => {
  await page.goto('/')
  await expect(page.locator('#app-menu')).toContainText('Ready to use offline')
  await start(page, 7)
  for (let i = 1; i <= 7; i++) await tap(page, `Demo ${i}`, i % 4)
  await saved(page)
  await context.setOffline(true)
  await page.reload()
  await expect(page.getByRole('heading', { name: /7 reps/ })).toBeVisible()
  await tap(page, 'Passer 21', 2)
  await saved(page)
  await page.getByRole('button', { name: 'Review' }).click()
  await expect(page.getByTestId('team-total')).toContainText('8')
})

test('counts a bounced tap once, and Put back restores an undone rep', async ({ page }) => {
  await start(page)
  const three = page.getByRole('button', { name: 'Passer 08 grade 3', exact: true })
  const heading = page.getByRole('heading', { level: 1 })
  await three.evaluate((b: HTMLElement) => { b.click(); b.click() })
  await expect(heading).toContainText('1 rep')
  await page.getByRole('button', { name: 'Passer 08 grade 2', exact: true }).click() // A different grade always counts.
  await expect(heading).toContainText('2 reps')
  await page.getByRole('button', { name: 'Undo' }).click()
  await expect(page.getByTestId('last-entry')).toHaveText('Removed Passer 08 / Float / 2')
  await expect(heading).toContainText('1 rep')
  await page.getByRole('button', { name: 'Put back' }).click()
  await expect(page.getByTestId('last-entry')).toHaveText('Passer 08 / Float / 2')
  await expect(heading).toContainText('2 reps')
})

test('changes passers mid-drill without losing reps, and starts the next practice with them', async ({ page }) => {
  await start(page)
  await tap(page, 'Passer 08', 3)
  await page.getByRole('button', { name: 'Change passers' }).click()
  const sheet = page.getByRole('dialog', { name: 'Change passers' })
  await sheet.getByRole('button', { name: 'Passer 08' }).click()
  await sheet.getByRole('button', { name: 'Close' }).click()
  await expect(page.locator('.passer')).toHaveCount(2)
  await expect(page.getByRole('heading', { level: 1 })).toContainText('1 rep')
  await saved(page)
  await page.reload()
  await expect(page.locator('.passer')).toHaveCount(2)
  await tap(page, 'Passer 12', 2)
  await saved(page) // Review stays put while a rep is still being saved.
  await page.getByRole('button', { name: 'Review' }).click()
  await expect(page.getByTestId('team-total').first()).toContainText('2.50')
  await page.getByRole('button', { name: 'Finish practice' }).click()
  await page.getByRole('button', { name: 'Finish', exact: true }).click()
  await page.goto('/#/new')
  await expect(page.getByRole('list', { name: 'Lineup' }).getByRole('listitem')).toHaveCount(2)
  await expect(page.getByText('These are the passers from your last practice.')).toBeVisible()
})
