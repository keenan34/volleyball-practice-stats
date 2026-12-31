import { expect, test, type Browser, type Page } from '@playwright/test'
import { scoutingPdf } from '../fixtures/scoutingPdf'
import { CURRENT, OLD, OTHER, workbook } from '../fixtures/workbook'

const STORE = 'http://127.0.0.1:8080'
const PATH = 'projects/demo-lfc/databases/(default)/documents'
const owner = { Authorization: 'Bearer owner', 'Content-Type': 'application/json' }
const ADMIN = 'admin@test.example'
const COACH = 'coach@test.example'

test.beforeEach(async () => {
  await fetch(`${STORE}/emulator/v1/${PATH}`, { method: 'DELETE' })
  const body = JSON.stringify({ fields: { name: { stringValue: 'Head' }, role: { stringValue: 'admin' } } })
  const made = await fetch(`${STORE}/v1/${PATH}/teams/lfc/members/${ADMIN}`, { method: 'PATCH', headers: owner, body })
  expect(made.ok).toBe(true)
})

async function device(browser: Browser, email: string): Promise<Page> {
  const page = await (await browser.newContext()).newPage()
  await page.goto('/')
  await signIn(page, email)
  return page
}
async function signIn(page: Page, email: string) {
  await page.getByLabel('Test email').fill(email)
  await page.getByRole('button', { name: 'Test sign-in' }).click()
}
const synced = (page: Page) => expect(page.getByTestId('sync')).toContainText('Everything is saved to the team.', { timeout: 20_000 })
async function resync(page: Page) {
  await page.goto('/#/reports')
  await page.goto('/#/')
  await page.evaluate(() => dispatchEvent(new Event('focus')))
}
async function addRoster(page: Page) {
  await page.goto('/#/roster')
  await page.getByRole('button', { name: 'Add players' }).click()
  await page.getByLabel('Roster text').fill('4 Avery Stone\n7 Jordan Pike')
  await page.getByRole('button', { name: 'Add 2 players' }).click()
  await page.goto('/#/')
  await synced(page)
}

test('a stranger sees nothing, and an admin lets a coach in', async ({ browser }) => {
  const coach = await device(browser, COACH)
  await expect(coach.getByRole('alert')).toContainText(`${COACH} is not on the staff list`)
  const admin = await device(browser, ADMIN)
  await admin.getByRole('button', { name: 'Menu' }).click()
  await admin.getByRole('link', { name: 'Admin' }).click()
  await admin.getByLabel('Google email').fill('Coach@Test.example')
  await admin.getByRole('region', { name: 'People' }).getByLabel('Name').fill('Sam')
  await admin.getByRole('button', { name: 'Add', exact: true }).click()
  await expect(admin.getByRole('status')).toContainText(`Added ${COACH}`)
  await coach.getByRole('button', { name: 'Try again' }).click()
  await coach.getByRole('button', { name: 'Menu' }).click()
  await expect(coach.getByRole('link', { name: 'Account' })).toBeVisible()
  // Coaches cannot manage.
  await coach.goto('/#/team')
  await expect(coach.getByRole('heading', { name: 'Account', exact: true })).toBeVisible()
  await expect(coach.getByRole('region', { name: 'People' })).toHaveCount(0)
  await coach.goto('/#/roster')
  await expect(coach.getByRole('region', { name: 'Roster' })).toBeVisible()
  await expect(coach.getByRole('button', { name: /^(Edit|Add players)/ })).toHaveCount(0)
  await coach.goto('/#/import')
  await expect(coach.getByText('Only an admin can import the workbook.')).toBeVisible()

  await admin.getByRole('button', { name: `Remove ${COACH}` }).click()
  await admin.getByRole('dialog').getByRole('button', { name: 'Remove' }).click()
  await expect(admin.getByRole('status')).toContainText('Removed')
  await coach.reload()
  await expect(coach.getByRole('alert')).toContainText('not on the staff list')
  expect(await coach.evaluate(async () => (await indexedDB.databases()).map((d) => d.name))).not.toContain('lfc-team')
})

test('a second device gets the roster, import and practice, including reps recorded offline', async ({ browser }) => {
  test.slow()
  const one = await device(browser, ADMIN)
  await synced(one)
  await addRoster(one)
  await one.goto('/#/import')
  await expect(one.getByRole('heading', { name: 'Import Excel' })).toBeVisible()
  await one.locator('input[type=file]').setInputFiles({ name: 's.xlsx', mimeType: 'application/octet-stream', buffer: Buffer.from(workbook(CURRENT, OLD, OTHER)) })
  await one.getByRole('combobox', { name: 'Jo', exact: true }).selectOption({ label: '7 Jordan Pike' })
  await one.getByRole('combobox', { name: 'Jo P', exact: true }).selectOption({ label: '7 Jordan Pike' })
  await one.getByRole('button', { name: 'Import 14 reps' }).click()
  await expect(one.getByRole('status')).toContainText('Imported 14 reps')

  await one.goto('/#/new')
  await one.getByRole('button', { name: 'Float' }).click()
  await one.getByRole('button', { name: 'Start recording' }).click()
  await one.getByRole('button', { name: 'Avery Stone grade 3' }).click()
  await one.context().setOffline(true)
  await one.getByRole('button', { name: 'Avery Stone grade 2' }).click()
  await expect(one.getByTestId('save-state')).toHaveText('Saved on this device')
  await one.getByRole('button', { name: 'Review' }).click()
  await one.getByRole('button', { name: 'Finish practice' }).click()
  await one.getByRole('button', { name: 'Finish', exact: true }).click()
  await one.getByRole('link', { name: 'Practices' }).click()
  await expect(one.getByTestId('sync')).toContainText(/Offline\. \d+ changes? (is|are) saved here/)
  await one.context().setOffline(false)
  await synced(one)

  const two = await device(browser, ADMIN)
  await synced(two)
  await two.goto('/#/reports')
  await expect(two.getByTestId('scope')).toContainText('16 reps from 2 practices and undated Excel totals')
  await two.goto('/#/reports?view=serving')
  await expect(two.locator('.rankings tbody tr')).toHaveCount(2)
  await two.goto('/#/team')
  await expect(two.locator('.recent li')).toHaveCount(3)

  // Deleting a finished practice on one device removes it from the other.
  await two.goto('/#/practices')
  await two.locator('a.practice[href$="/review"]').click()
  await two.getByRole('button', { name: 'Delete this practice' }).click()
  await expect(two.getByText('permanently deletes 2 reps for the whole team')).toBeVisible()
  await two.getByRole('button', { name: 'Delete', exact: true }).click()
  await synced(two)
  await resync(one)
  await one.goto('/#/practices')
  // If this device looked just before the deletion was uploaded, it looks again within 15 seconds.
  await expect(one.locator('a.practice[href$="/review"]')).toHaveCount(0, { timeout: 20_000 })

  // Signing out leaves nothing behind.
  await two.goto('/#/team')
  await two.getByRole('button', { name: 'Sign out' }).click()
  await expect(two.getByRole('heading', { name: 'Staff sign-in' })).toBeVisible()
  // Signing out reloads the page, so ask again if that interrupts the question.
  await expect(async () => {
    expect(await two.evaluate(async () => (await indexedDB.databases()).map((d) => d.name))).not.toContain('lfc-team')
  }).toPass({ timeout: 10_000 })
})

test('practices from before signing in can be added, matched to the team’s players', async ({ browser }) => {
  const admin = await device(browser, ADMIN)
  await synced(admin)
  await addRoster(admin)

  const page = await (await browser.newContext()).newPage()
  await page.goto('/')
  await page.getByRole('button', { name: 'Use without signing in' }).click()
  await page.goto('/#/roster')
  await page.getByRole('button', { name: 'Add players' }).click()
  await page.getByLabel('Roster text').fill('4 Avery Stone')
  await page.getByRole('button', { name: 'Add 1 player' }).click()
  await expect(page.getByRole('status')).toContainText('Added 1 player')
  await page.goto('/#/new')
  await page.getByRole('button', { name: 'Float' }).click()
  await page.getByRole('button', { name: 'Start recording' }).click()
  await page.getByRole('button', { name: 'Avery Stone grade 3' }).click()
  await expect(page.getByTestId('save-state')).toHaveText('Saved on this device')
  await page.goto('/#/team')
  await page.getByRole('button', { name: 'Sign in to share' }).click()
  await signIn(page, ADMIN)
  await page.getByRole('link', { name: 'Choose what to add' }).click()
  await page.getByRole('button', { name: 'Add 1 to the team' }).click()
  await expect(page.getByRole('status')).toContainText('Added 1 practice')
  await page.goto('/#/')
  await synced(page)
  await page.goto('/#/roster')
  await expect(page.locator('.players li')).toHaveCount(2)

  await resync(admin)
  await admin.goto('/#/practices')
  await expect(admin.getByText('Serve receive')).toBeVisible({ timeout: 20_000 })
})

test('an opponent imported on one device appears on every device', async ({ browser }) => {
  test.slow()
  const one = await device(browser, ADMIN)
  await synced(one)
  const two = await device(browser, ADMIN)
  await synced(two)
  for (const d of [one, two]) await d.goto('/#/scouting')
  await expect(two.getByRole('heading', { name: 'Drop a VolleyMetrics' })).toBeVisible()
  await one.locator('input[type=file]').setInputFiles({ name: 'demo.pdf', mimeType: 'application/pdf', buffer: scoutingPdf() })
  await expect(one.getByRole('heading', { name: 'Northside College' })).toBeVisible()
  // The other device is only left open: it looks again within 15 seconds.
  await expect(two.getByRole('heading', { name: 'Northside College' })).toBeVisible({ timeout: 35_000 })
  await two.getByRole('button', { name: 'Heat Maps', exact: true }).click()
  await expect(two.locator('.scout-court-card')).toContainText('43 balls')
  await one.getByPlaceholder('Add a game-plan point').fill('Watch the short serve')
  await one.getByRole('button', { name: 'Add', exact: true }).click()
  await two.getByRole('button', { name: '1-Page Scout', exact: true }).click()
  await expect(two.getByText('Watch the short serve')).toBeVisible({ timeout: 35_000 })
  await two.getByRole('button', { name: 'Rename set calls' }).click()
  await two.getByRole('textbox', { name: 'Go', exact: true }).fill('Shoot')
  await two.getByRole('button', { name: 'Save names' }).click()
  await expect(one.locator('.scout-set-pills')).toContainText('Shoot', { timeout: 35_000 })
  await resync(one)
  await one.goto('/#/team')
  await expect(one.getByText('Opponent, Northside College')).toBeVisible({ timeout: 35_000 })
  await expect(one.getByText('Set call names')).toBeVisible()
  await one.goto('/#/scouting')
  await two.getByRole('button', { name: 'Remove', exact: true }).click()
  await expect(two.getByRole('dialog')).toContainText('for all staff, on every device')
  await two.getByRole('dialog').getByRole('button', { name: 'Remove' }).click()
  await expect(one.getByRole('heading', { name: 'Drop a VolleyMetrics' })).toBeVisible({ timeout: 35_000 })
})

test('a slideshow opens on its owner’s devices and nobody else’s', async ({ browser }) => {
  test.slow()
  const one = await device(browser, ADMIN)
  await synced(one)
  await one.goto('/#/team')
  await one.getByLabel('Google email').fill(COACH)
  await one.getByRole('button', { name: 'Add', exact: true }).click()
  await expect(one.getByRole('status')).toContainText(`Added ${COACH}`)
  await one.getByRole('link', { name: 'My slideshow' }).click()
  await expect(one.getByRole('heading', { name: 'No slideshow yet' })).toBeVisible()
  const pages = scoutingPdf()
  await one.getByLabel('Slideshow file').setInputFiles({ name: 'wrong.pdf', mimeType: 'application/pdf', buffer: Buffer.from('hello') })
  await expect(one.getByRole('alert')).toContainText('Choose a PDF or a web page')
  // Padded past one piece, so putting the pieces back together is tested too.
  await one.getByLabel('Slideshow file').setInputFiles({ name: 'deck.pdf', mimeType: 'application/pdf', buffer: Buffer.concat([pages, Buffer.from(`\n%${'x'.repeat(1_000_000)}\n`), pages.subarray(pages.lastIndexOf('startxref'))]) })
  await expect(one.locator('canvas[data-page="1"]')).toBeVisible({ timeout: 20_000 })
  const two = await device(browser, ADMIN)
  await synced(two)
  await two.goto('/#/slides')
  await expect(two.locator('canvas[data-page="1"]')).toBeVisible({ timeout: 20_000 })
  // Refreshing opens the page before the sign-in has loaded.
  await two.reload()
  await expect(two.locator('canvas[data-page="1"]')).toBeVisible({ timeout: 20_000 })
  await expect(two.getByRole('alert')).toHaveCount(0)
  await two.locator('.slide-bar').getByRole('button', { name: 'Next slide', exact: true }).click()
  await expect(two.locator('canvas[data-page="2"]')).toBeVisible()
  await two.keyboard.press('ArrowLeft')
  await expect(two.locator('canvas[data-page="1"]')).toBeVisible()
  // A web page keeps its own buttons, and cannot reach the app.
  const deck = `<!doctype html><button onclick="this.textContent = 'Second'">First</button><p></p><script>try { document.querySelector('p').textContent = localStorage.length } catch { document.querySelector('p').textContent = 'alone' }</script>`
  await two.getByLabel('Slideshow file').setInputFiles({ name: 'deck.html', mimeType: 'text/html', buffer: Buffer.from(deck) })
  const inside = two.frameLocator('iframe[title=Slideshow]')
  await inside.getByRole('button', { name: 'First' }).click({ timeout: 20_000 })
  await expect(inside.getByRole('button', { name: 'Second' })).toBeVisible()
  await expect(inside.locator('p')).toHaveText('alone')
  // Full screen, and the same where the browser has none.
  const deckBox = two.locator('.deck')
  await two.getByRole('button', { name: 'Full screen' }).click()
  await expect(deckBox).toHaveClass(/filled/)
  await two.evaluate(() => document.exitFullscreen())
  await expect(deckBox).not.toHaveClass(/filled/)
  await two.waitForTimeout(300) // Clicks are lost while the window is still changing size.
  await two.evaluate(() => { Element.prototype.requestFullscreen = () => Promise.reject(new Error('refused')) })
  await two.getByRole('button', { name: 'Full screen' }).click()
  expect(await deckBox.boundingBox()).toEqual({ x: 0, y: 0, width: 1024, height: 768 })
  await two.getByRole('button', { name: 'Exit full screen' }).click()
  await expect(deckBox).not.toHaveClass(/filled/)
  const coach = await device(browser, COACH)
  await synced(coach)
  await coach.goto('/#/slides')
  await expect(coach.getByRole('heading', { name: 'No slideshow yet' })).toBeVisible()
  await two.getByRole('button', { name: 'Remove', exact: true }).click()
  await two.getByRole('dialog').getByRole('button', { name: 'Remove' }).click()
  await expect(two.getByRole('heading', { name: 'No slideshow yet' })).toBeVisible()
})
