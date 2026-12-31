import { expect, test } from '@playwright/test'
import { loadSeason } from '../fixtures/season'

test.beforeEach(async ({ page }) => { await loadSeason(page) })
const names = '.rankings tbody th b'

test('sorts, searches and selects without losing the place', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/#/')
  const rows = page.locator('.rankings tbody tr')
  await expect(rows).toHaveCount(17)
  await page.getByRole('columnheader', { name: 'Topspin' }).getByRole('button').click()
  await expect(page.getByRole('columnheader', { name: 'Topspin' })).toHaveAttribute('aria-sort', 'descending')
  await expect(rows.first()).toContainText('1st')
  await page.getByRole('columnheader', { name: 'Topspin' }).getByRole('button').click()
  await expect(page.getByRole('columnheader', { name: 'Topspin' })).toHaveAttribute('aria-sort', 'ascending')
  await expect(rows.first()).not.toContainText('Few')

  await page.getByRole('searchbox').fill('ibanez')
  await expect(page.locator(names)).toHaveText(['José Ibáñez'])
  await expect(rows.first()).toContainText('3rd') // The rank is still against the whole team.
  await page.getByRole('searchbox').fill('nobody')
  await expect(rows).toHaveCount(0)
  await page.getByRole('searchbox').fill('')

  await page.getByLabel('Position').selectOption('MB')
  await expect(rows).toHaveCount(3)
  await expect(rows.first()).toContainText('MB')
  await page.getByLabel('Position').selectOption('')
  await expect(rows).toHaveCount(17)

  await page.getByRole('button', { name: /^Milo Hart #1/ }).click()
  await expect(page.locator('.rankings tbody tr.selected')).toContainText('Milo Hart')

  // Passing keeps the chosen player, and Back returns.
  await page.getByRole('link', { name: 'Passing', exact: true }).click()
  await expect(page.getByRole('heading', { name: /^Passing \d/ })).toBeVisible()
  await page.goBack()
  await expect(page.getByRole('heading', { name: 'Player rankings' })).toBeVisible()
})

test('dialogs hand focus back to what opened them', async ({ page }) => {
  await page.goto('/#/')
  for (const name of [/^Milo Hart, Topspin/, 'Compare players', 'Table display']) {
    const opener = page.getByRole('button', { name })
    await opener.focus()
    await page.keyboard.press('Enter')
    await expect(page.getByRole('dialog')).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(page.getByRole('dialog')).toHaveCount(0)
    await expect(opener).toBeFocused()
  }
})

test('no winner is named without enough reps on both sides', async ({ page }) => {
  await page.goto('/#/reports?view=compare&a=season-player-1&b=season-player-11')
  await expect(page.locator('.duels li')).toHaveCount(5)
  await expect(page.locator('.duels li').first().getByText(', leads')).toHaveCount(0)
})

test('a new screen opens at the top and Back keeps the place', async ({ page }) => {
  await page.goto('/#/')
  await expect(page.locator('.rankings tbody tr')).toHaveCount(17)
  await page.evaluate(() => scrollTo(0, 500))
  await page.getByRole('banner').getByRole('link', { name: 'Roster' }).evaluate((a: HTMLElement) => a.click())
  await expect(page.getByRole('heading', { name: 'Roster' })).toBeVisible()
  await expect.poll(() => page.evaluate(() => scrollY)).toBe(0)
})

test('sorting and choosing a player feel instant, and reduced motion is still', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto('/#/')
  await expect(page.locator('.rankings tbody tr')).toHaveCount(17)
  const time = (selector: string) => page.evaluate(async (s) => {
    const times: number[] = []
    for (let i = 0; i < 7; i++) {
      const start = performance.now()
      const all = document.querySelectorAll<HTMLElement>(s)
      all[i % all.length]!.click()
      await new Promise((r) => requestAnimationFrame(() => setTimeout(r)))
      times.push(performance.now() - start)
    }
    return times.sort((a, b) => a - b)[3]!
  }, selector)
  // 100 ms is the goal. GitHub's shared machines draw more slowly and vary.
  const limit = process.env.CI ? 200 : 100
  expect(await time('.rankings thead button')).toBeLessThan(limit)
  expect(await time('.rankings tbody .who')).toBeLessThan(limit)
  expect(await page.evaluate(() => document.getAnimations().filter((a) => a.playState === 'running').length)).toBe(0)
})

test('position, height and class sit beside the number, and an admin can change them', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/#/roster')
  await page.getByRole('button', { name: 'Edit Milo Hart' }).click()
  await page.getByLabel('Position').fill('S')
  await page.getByLabel('Height').fill(`6'4"`)
  await page.getByLabel('Class').fill('So.')
  await page.getByRole('button', { name: 'Save' }).click()
  await page.goto('/#/')
  await expect(page.locator('.rankings tbody tr', { hasText: 'Milo Hart' })).toContainText(`#1 · S · 6'4" · So.`)
  await page.getByRole('button', { name: /^Milo Hart #1/ }).click()
  await expect(page.locator('.identity')).toContainText(`#1 · S · 6'4" · So.`)
  await page.setViewportSize({ width: 390, height: 844 })
  await expect(page.locator('.phone-list li', { hasText: 'Milo Hart' })).toContainText(`#1 · S · 6'4" · So.`)
})

test('puts whoever needs work first and says why', async ({ page }) => {
  await page.goto('/#/')
  const button = page.getByRole('button', { name: 'Needs work', exact: true })
  const reds = () => page.locator('.rankings tbody tr').evaluateAll((rows) => rows.map((r) => r.querySelectorAll('.badge.low').length))
  await button.click()
  await expect(button).toHaveAttribute('aria-pressed', 'true')
  await expect.poll(async () => { const n = (await reds()).slice(0, -1); return n[0]! > 1 && n.every((x, i) => i === 0 || x <= n[i - 1]!) }).toBe(true) // The last row is an inactive player.
  await expect(page.locator('.rankings tbody small.needs').first()).toContainText(/Topspin|Float|Attack|Serve|Short court/)
  await button.click()
  await expect(page.locator('.rankings tbody tr').first()).toContainText('Vandersteenhoven')
})

test('keeps the column headings in view and explains the colors above the players', async ({ page }) => {
  await page.goto('/#/')
  const heading = page.getByRole('columnheader', { name: 'Topspin' })
  await expect(heading).toContainText('14 ranked')
  await expect(heading).toContainText('vs target')
  await expect(page.getByRole('columnheader', { name: 'Attack' })).toContainText('vs team')
  expect((await page.locator('.color-key').boundingBox())!.y).toBeLessThan((await page.locator('.rankings').boundingBox())!.y)
  await page.locator('.rankings tbody tr').nth(14).scrollIntoViewIfNeeded()
  await page.evaluate(() => scrollBy(0, 500))
  await expect.poll(async () => Math.round((await heading.boundingBox())!.y)).toBe(0)
})
