import { readFile } from 'node:fs/promises'
import { expect, test, type Page } from '@playwright/test'

const tap = (page: Page, player: string, grade: number) =>
  page.getByRole('button', { name: `${player} grade ${grade}`, exact: true }).click()
const saved = (page: Page) => expect(page.getByTestId('save-state')).toHaveText('✓ Saved on this device')
const serve = (page: Page, name: string) => page.getByRole('group', { name: 'Serve type' }).getByRole('button', { name }).click()

async function start(page: Page, extraPlayers = 0) {
  await page.goto('/')
  await page.getByRole('link', { name: 'Take stats' }).click()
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
  await expect(page.getByTestId('last-entry')).toHaveText('Passer 08 / Topspin / 2')
  await saved(page)

  await page.reload()
  await expect(page.getByTestId('serve-banner')).toHaveText('Recording Topspin serves')
  await expect(page.getByTestId('last-entry')).toHaveText('Passer 08 / Topspin / 2')

  await page.getByRole('button', { name: 'Review' }).click()
  await expect(page.getByTestId('team-total')).toHaveText(/TeamAll10124\s*2\.0025\.0%75\.0%/)
  await page.getByRole('button', { name: 'Finish practice' }).click()
  await page.getByRole('button', { name: 'Finish', exact: true }).click()
  await expect(page.getByRole('heading', { name: /Practice report/ })).toBeVisible()

  const download = page.waitForEvent('download')
  await page.evaluate(() => { Object.defineProperty(navigator, 'canShare', { value: undefined }) })
  await page.getByRole('button', { name: 'Export CSV' }).click()
  const file = await download
  expect(file.suggestedFilename()).toMatch(/^serve-receive-reps_\d{4}-\d{2}-\d{2}_[\w-]{36}_\w+\.csv$/)
  const lines = (await readFile(await file.path(), 'utf8')).trim().split('\r\n')
  expect(lines).toHaveLength(5)

  await page.getByRole('link', { name: 'Practices', exact: true }).click()
  await expect(page.getByRole('link', { name: 'View report' })).toHaveCount(1)
  await expect(page.getByRole('link', { name: 'Resume' })).toHaveCount(0)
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
  await expect(second.getByText('open in another tab')).toBeVisible()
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
  await expect(page.getByText('Ready to use offline')).toBeVisible()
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
