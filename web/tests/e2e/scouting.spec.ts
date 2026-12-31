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

test('a pasted roster shows who is gone, new and back', async ({ page }) => {
  await load(page)
  const section = page.getByRole('region', { name: 'Roster changes' })
  await section.getByRole('button', { name: 'Add their roster' }).click()
  const box = page.getByLabel('Roster page')
  await box.fill('1\tKim Foxtrot\tOH\t6-1\tFr.')
  await expect(page.getByRole('alert')).toContainText('None of these 1 players are in the report')
  await expect(page.getByRole('button', { name: 'Save roster' })).toBeDisabled()
  await box.fill(`2027 Roster\nMB 6'7"\n9\nKim Foxtrot\nFreshman Elgin, Ill.\nOH 6'2"\n14\nTest Bravo\nJunior Lodi, Wis.`)
  await expect(page.getByRole('dialog').getByRole('status')).toHaveText('2027 roster. Found 2 players: 1 back, 1 new. 1 from the report is gone.')
  await page.getByRole('button', { name: 'Save roster' }).click()
  await expect(section.getByRole('heading', { name: '2027 Roster' })).toBeVisible()
  await expect(section.locator('.gone')).toContainText('#10 Alpha')
  await expect(section.locator('.new')).toContainText(`#9 Kim FoxtrotMB · 6'7" · Fr.`)
  await expect(section.locator('.back')).toContainText(`#14 Test BravoOH · 6'2" · Jr. · was #4`)
  // The plan no longer says to serve someone who left.
  await expect(page.getByRole('heading', { name: 'Serve #10 Alpha' })).toHaveCount(0)
  // The new middle would hit, but not pass.
  await expect(page.locator('.scout-new')).toHaveText([`New, no numbers yet#9 Kim FoxtrotMB · 6'7" · Fr.`])
  await page.reload()
  await page.getByRole('button', { name: 'Full Stats', exact: true }).click()
  // Back first, then new, then gone.
  const rows = page.locator('.scout-table').first().locator('tbody tr')
  await expect(rows).toHaveCount(3)
  await expect(rows.nth(0)).toContainText(`#14 Test Bravo6'2"Jr.`)
  await expect(rows.nth(1)).toContainText(`#9 Kim FoxtrotNew6'7"Fr.MB—`)
  await expect(rows.nth(2)).toContainText('#10 AlphaGone')
  await page.getByRole('button', { name: 'Heat Maps', exact: true }).click()
  const hitter = page.locator('.scout-select', { hasText: 'Hitter' }).locator('select')
  await expect(hitter.locator('optgroup[label^=New] option')).toHaveText([`Kim Foxtrot · MB · 6'7" · Fr.`])
  await expect(hitter.locator('optgroup[label^=New] option')).toBeDisabled()
})

test('tables sort, servers appear on the scout tab with heat map links, and staff can enter 0-3 receive stats', async ({ page }) => {
  await load(page)

  // Opponent Servers card is on the 1-Page Scout with Opp GP% and clicks through to Serve Heat Map.
  const servers = page.getByRole('region', { name: 'Opponent servers' })
  await expect(servers).toContainText('Demo Alpha')
  await expect(servers).toContainText('Jump Float')
  await expect(servers).toContainText('40.0%')
  await servers.getByRole('button', { name: /Demo Alpha/ }).click()
  await expect(page.getByRole('heading', { name: /Demo Alpha — Jump Float/ })).toBeVisible()
  await expect(page.locator('.scout-focus-box')).toContainText('Zone 1')

  // Set-call pill jumps directly into that attack route's heat map with a Defensive focus callout.
  await page.getByRole('button', { name: '1-Page Scout', exact: true }).click()
  await page.locator('.scout-set-pills button.scout-pill-btn').first().click()
  await expect(page.getByRole('heading', { name: /Go Sets/ })).toBeVisible()
  await expect(page.locator('.scout-focus-box')).toContainText('Defensive focus')

  // Staff 0-3 receive stats can be entered, survive reload + PDF re-import, and show alongside VM index.
  await page.getByRole('button', { name: '1-Page Scout', exact: true }).click()
  await page.getByRole('button', { name: 'Add 0–3 receive stats' }).click()
  const dialog = page.getByRole('dialog', { name: 'Staff Receive Stats (0–3 scale)' })
  await dialog.getByLabel('#10 Alpha grade 3').fill('4')
  await dialog.getByLabel('#10 Alpha grade 1').fill('2')
  await dialog.getByLabel('New passer jersey').fill('25')
  await dialog.getByLabel('New passer name').fill('Casey Very-Long-Hyphenated-Name')
  await dialog.getByRole('button', { name: 'Add player' }).click()
  await dialog.getByLabel('#25 Casey Very-Long-Hyphenated-Name grade 2').fill('5')
  // Full-width dialog shows long names and all grade columns without horizontal scrolling on desktop.
  const noHorizontalScroll = await dialog.locator('.scout-table-wrap').evaluate((el) => el.scrollWidth <= el.clientWidth + 1)
  expect(noHorizontalScroll).toBe(true)
  await dialog.getByRole('button', { name: 'Save 0–3 stats' }).click()
  await expect(page.getByText('2.33')).toBeVisible()
  await expect(page.getByText('#25 Casey Very-Long-Hyphenated-Name')).toBeVisible()
  await page.reload()
  await expect(page.getByText('#25 Casey Very-Long-Hyphenated-Name')).toBeVisible()
  await page.locator('input[type=file]').setInputFiles(file())
  await expect(page.getByText('#25 Casey Very-Long-Hyphenated-Name')).toBeVisible()

  // Full Stats table sorts by Error %.
  await page.getByRole('button', { name: 'Full Stats', exact: true }).click()
  const table = page.locator('.scout-table').first()
  await table.getByRole('button', { name: 'Err%', exact: true }).click()
  await expect(table.locator('tbody tr').first()).toContainText('Bravo')
  await table.getByRole('button', { name: 'Kills', exact: true }).click()
  await expect(table.locator('tbody tr').first()).toContainText('Alpha')
})
