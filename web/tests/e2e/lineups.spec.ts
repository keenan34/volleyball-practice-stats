import { expect, test } from '@playwright/test'
import { loadSeason } from '../fixtures/season'

test('suggests, rotates, saves, and replaces someone who is hurt', async ({ page }) => {
  await loadSeason(page, false)
  await page.goto('/#/')
  await page.getByRole('link', { name: 'Lineups' }).click()
  await expect(page.getByText('Still needed: setter, outside 1')).toBeVisible()

  await page.getByRole('button', { name: 'Serving', exact: true }).click()
  const scores = page.getByRole('region', { name: 'Lineup scores' })
  await expect(scores.locator('.score-row').first()).toContainText('100/100')
  const turns = page.getByRole('region', { name: 'All six rotations' })
  await expect(turns.getByText('Weakest', { exact: true })).toHaveCount(1)

  const heading = page.getByRole('heading', { name: /^Rotation/ })
  const first = await heading.textContent()
  await page.getByRole('button', { name: 'Next rotation' }).click()
  await expect(heading).toContainText('Rotation 2')
  for (let i = 0; i < 5; i++) await page.getByRole('button', { name: 'Next rotation' }).click()
  await expect(heading).toHaveText(first!)
  // Two quick taps both count, even while the players are still moving.
  await page.getByRole('button', { name: 'Next rotation' }).evaluate((b: HTMLButtonElement) => { b.click(); b.click() })
  await expect(heading).toContainText('Rotation 3')
  await page.getByRole('button', { name: 'Previous rotation' }).evaluate((b: HTMLButtonElement) => { b.click(); b.click() })
  await expect(heading).toHaveText(first!)

  // Another outside, and the change is shown.
  const outside = page.getByRole('button', { name: /^Outside 1: / })
  const before = await outside.getAttribute('aria-label')
  await outside.click()
  await page.getByRole('dialog').locator('.choose button[aria-pressed=false]').first().click()
  await expect(outside).not.toHaveAttribute('aria-label', before!)
  await expect(scores).toContainText('→')

  await page.getByRole('button', { name: 'Save', exact: true }).click()
  await page.getByRole('dialog').getByLabel('Name').fill('Serving six')
  await page.getByRole('dialog').getByRole('button', { name: 'Save', exact: true }).click()
  await expect(page.getByText('Saved Serving six.')).toBeVisible()
  await page.reload()
  await page.getByRole('button', { name: 'Serving six' }).click()
  await expect(page.getByRole('button', { name: 'Serving six' })).toHaveAttribute('aria-pressed', 'true')

  const setter = (await page.getByRole('button', { name: /^Setter: / }).getAttribute('aria-label'))!.replace('Setter: ', '').replace(/, .*/, '')
  await page.getByRole('button', { name: 'Who can play' }).click()
  await page.getByRole('group', { name: setter }).getByRole('button', { name: 'Out' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Close' }).click()
  const hurt = page.getByRole('region', { name: 'Replacements needed' })
  await expect(hurt).toContainText(setter)
  await expect(page.getByRole('navigation', { name: 'Saved lineups' })).toContainText('1 out')
  await hurt.getByRole('button').first().click()
  await expect(hurt).toHaveCount(0)

  // Everywhere else says so too, and a new practice leaves them out.
  await page.goto('/#/roster')
  await expect(page.getByRole('listitem').filter({ hasText: setter })).toContainText('Out')
  await page.goto('/#/new')
  await expect(page.getByRole('button', { name: `${setter}, out` })).toHaveAttribute('aria-pressed', 'false')
})

test('suggests quickly', async ({ page }) => {
  await loadSeason(page, false)
  await page.goto('/#/lineups')
  await page.getByRole('button', { name: 'Balanced', exact: true }).waitFor()
  const ms = await page.evaluate(async () => {
    const button = [...document.querySelectorAll('button')].find((b) => b.textContent === '6-2')!
    const start = performance.now()
    button.click()
    await new Promise((r) => requestAnimationFrame(() => setTimeout(r)))
    return performance.now() - start
  })
  expect(ms).toBeLessThan(process.env.CI ? 600 : 200)
})
