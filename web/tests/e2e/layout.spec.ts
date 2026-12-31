import { expect, test, type Page } from '@playwright/test'
import { scoutingPdf } from '../fixtures/scoutingPdf'
import { loadSeason } from '../fixtures/season'

const SIZES = [
  [320, 568], [320, 844], [360, 640], [360, 800], [375, 667], [375, 812], [390, 844], [393, 852], [412, 915], [414, 896], [430, 932], [480, 800], [540, 720],
  [568, 320], [667, 375], [844, 390], [932, 430], [600, 960], [744, 1133], [768, 1024], [820, 1180], [1024, 768], [1180, 820], [1280, 720], [1366, 768], [1440, 900], [1920, 1080], [2048, 1152],
  // One pixel either side of every change of layout.
  [370, 800], [371, 800], [399, 800], [401, 800], [415, 800], [417, 800], [749, 900], [750, 900], [751, 900], [1100, 800], [1101, 800],
] as const

/** Nothing may stick out sideways, be cut off, or hide a skill. */
async function check(page: Page, where: string): Promise<string[]> {
  const bad = await page.evaluate(() => {
    const out: string[] = []
    const wide = document.documentElement.clientWidth
    if (document.documentElement.scrollWidth > wide + 1) out.push(`page is ${document.documentElement.scrollWidth} wide`)
    const scope = document.querySelector('dialog[open]') ?? document.body
    const name = (e: Element) => `${e.tagName}.${e.getAttribute('class') ?? ''} "${(e.textContent ?? '').trim().slice(0, 30)}"`
    for (const e of scope.querySelectorAll('button, a, h1, h2, h3, th, td, b, strong, small, input, select, [data-qa-fit], .scout-table-wrap, [data-qa-skill], text')) {
      const r = e.getBoundingClientRect()
      if (r.width === 0 || e.closest('.scout-table-wrap > *, .sr, .passer-name strong, .long, .skip, .menu, details:not([open]) > :not(summary)') || getComputedStyle(e).visibility === 'hidden') continue
      if (r.left < -1 || r.right > wide + 1) out.push(`off screen: ${name(e)}`)
      // Wide scouting tables scroll inside their own frame, so only the frame has to fit.
      const inner = e.matches('select, input, svg *, .scout-table-wrap') ? 0 : e.scrollWidth - e.clientWidth
      if (e.clientWidth > 0 && inner > 1) out.push(`cut off by ${inner}: ${name(e)}`)
    }
    for (const group of scope.querySelectorAll('[data-qa-player-group]')) {
      const edge = group.getBoundingClientRect()
      const cells = [...group.querySelectorAll('[data-qa-skill]')]
      if (cells.some((c) => { const r = c.getBoundingClientRect(); return r.left < edge.left - 1 || r.right > edge.right + 1 || r.bottom > edge.bottom + 1 })) out.push(`skill outside its player: ${name(group)}`)
    }
    return [...new Set(out)].slice(0, 6)
  })
  return bad.map((b) => `${where}: ${b}`)
}
const settle = (page: Page) => page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))))
async function everySize(page: Page, name: string, sizes: readonly (readonly [number, number])[] = SIZES) {
  const bad: string[] = []
  for (const [width, height] of sizes) {
    await page.setViewportSize({ width, height })
    await settle(page)
    bad.push(...await check(page, `${name} at ${width}×${height}`))
  }
  expect.soft(bad).toEqual([])
}

/** Opens every Breakdown in the phone list. */
async function openAll(page: Page) {
  const all = page.locator('.phone-list details')
  await expect(all.first()).toBeVisible()
  await all.evaluateAll((e) => { for (const d of e) (d as HTMLDetailsElement).open = true })
}

test.beforeEach(async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await loadSeason(page)
})

test('all five skills show for every player at every size', async ({ page }) => {
  await page.goto('/#/')
  await expect(page.locator('.rankings tbody tr')).toHaveCount(17)
  await everySize(page, 'overview')
  await page.setViewportSize({ width: 320, height: 568 })
  const groups = page.locator('[data-qa-player-group]')
  await expect(groups).toHaveCount(17)
  for (const group of await groups.all()) {
    expect(await group.locator('[data-qa-skill]').evaluateAll((e) => e.map((x) => x.getAttribute('data-qa-skill')))).toEqual(['topspin', 'float', 'attack', 'serve', 'shortCourt'])
  }
  await expect(page.getByText('101–100')).toBeVisible()
  await expect(page.getByText('−1.000')).toBeVisible()
  const tops = await groups.first().locator('[data-qa-skill]').evaluateAll((e) => e.map((x) => Math.round(x.getBoundingClientRect().top)))
  expect(new Set(tops).size).toBe(1) // One row, even on the smallest phone.
})

for (const view of ['passing', 'attacking', 'serving', 'short-court']) {
  test(`the ${view} report fits`, async ({ page }) => {
    await page.goto(`/#/reports?view=${view}`)
    await expect(page.locator('.rankings tbody tr').first()).toBeVisible()
    await everySize(page, view)
    if (view === 'short-court') return
    await page.setViewportSize({ width: 390, height: 844 })
    await openAll(page)
    await everySize(page, `${view} breakdown`, SIZES.filter(([w]) => w <= 750))
  })
}
test('the court fits', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto('/#/reports?view=short-court')
  await page.getByRole('button', { name: 'Court', exact: true }).click()
  await expect(page.locator('.court')).toBeVisible()
  await everySize(page, 'court', SIZES.filter(([w]) => w >= 375))
})

const DIALOG_SIZES = SIZES.filter(([w, h]) => h < 450 || [320, 390, 750, 1100].includes(w) || w > 1400)
test('every dialog fits, and Close stays reachable', async ({ page }) => {
  test.slow()
  const dialog = page.getByRole('dialog')
  const inspect = async (name: string) => {
    await expect(dialog).toBeVisible()
    await everySize(page, name, DIALOG_SIZES)
    await page.setViewportSize({ width: 568, height: 320 })
    await dialog.evaluate((d) => { d.scrollTop = d.scrollHeight })
    await expect(dialog.getByRole('button', { name: 'Close' })).toBeInViewport()
    await dialog.getByRole('button', { name: 'Close' }).click()
    await expect(dialog).toHaveCount(0)
    await page.setViewportSize({ width: 390, height: 844 })
  }
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/#/')
  await page.getByRole('button', { name: /^Tobias .*, Topspin/ }).click()
  await inspect('score')
  await page.getByRole('button', { name: /^Tobias .* #0/ }).click()
  await inspect('profile')
  await page.getByRole('button', { name: 'Compare players' }).click()
  await inspect('compare')
  await page.getByRole('button', { name: 'Table display' }).click()
  await inspect('display')
  await page.getByRole('button', { name: 'Scoring guide' }).last().click()
  await inspect('guide')
  await page.goto('/#/reports')
  await page.getByRole('button', { name: 'Targets' }).click()
  await inspect('targets')
  await page.goto('/#/roster')
  await page.getByRole('button', { name: 'Edit Tobias' }).click()
  await inspect('edit player')
})

test('every other screen fits', async ({ page }) => {
  test.slow()
  for (const [name, path] of [
    ['practices', 'practices'], ['roster', 'roster'], ['new', 'new'], ['practice report', 'practice/season-practice-11/review'], ['player', 'reports/season-player-0'],
    ['compare', 'reports?view=compare&a=season-player-0&b=season-player-3'], ['one practice', 'reports?view=players&practice=season-practice-11'], ['dates', 'reports?view=players&from=2026-09-10&to=2026-09-30'],
    ['account', 'team'], ['backup', 'backup'], ['import', 'import'],
  ] as const) {
    await page.goto(`/#/${path}`)
    await expect(page.locator('h1')).toBeVisible()
    await everySize(page, name)
  }
})

test('recording fits, and a long name never changes the row height', async ({ page }) => {
  await page.goto('/#/new')
  await page.getByRole('button', { name: 'Everyone' }).click()
  await page.getByRole('button', { name: 'Float' }).click()
  await page.getByRole('button', { name: 'Start recording' }).click()
  await expect(page.locator('.passer')).toHaveCount(16)
  await page.setViewportSize({ width: 1024, height: 768 })
  const heights = await page.locator('.passer').evaluateAll((e) => e.map((x) => Math.round(x.getBoundingClientRect().height)))
  expect(new Set(heights).size).toBe(1)
  await everySize(page, 'recording')
  const small = await page.locator('.grade').evaluateAll((e) => e.filter((x) => { const r = x.getBoundingClientRect(); return r.width < 48 || r.height < 48 }).length)
  expect(small).toBe(0)
  // On a phone the jersey number sits above the surname, never under it.
  await page.setViewportSize({ width: 390, height: 844 })
  const tight = await page.locator('.passer').evaluateAll((e) => e.filter((x) => {
    const name = x.querySelector('.surname')!.getBoundingClientRect()
    return name.width < 20 || name.top < x.getBoundingClientRect().top + 20
  }).length)
  expect(tight).toBe(0)
})

test('larger text reflows instead of being cut', async ({ page }) => {
  await page.addInitScript(() => addEventListener('DOMContentLoaded', () => { document.documentElement.style.fontSize = '200%' }))
  await page.goto('/')
  await expect(page.locator('h1')).toBeVisible()
  await everySize(page, 'overview, text doubled', [[320, 800], [390, 844], [750, 900]])
  await page.goto('/#/reports?view=attacking')
  await openAll(page)
  await everySize(page, 'attacking, text doubled', [[320, 800], [390, 844]])
})

test('the first screen shows as many players as the design asks for', async ({ page }) => {
  await page.goto('/#/')
  await expect(page.locator('.rankings tbody tr')).toHaveCount(17)
  for (const [width, height, rows] of [[1920, 1080, 8], [1440, 900, 6], [1366, 768, 5]] as const) {
    await page.setViewportSize({ width, height })
    await settle(page)
    const seen = await page.locator('.rankings tbody tr').evaluateAll((e) => ({ whole: e.filter((r) => r.getBoundingClientRect().bottom <= innerHeight).length, first: e[0]!.getBoundingClientRect().top }))
    expect(seen.whole, `${width}×${height}`).toBeGreaterThanOrEqual(rows)
    expect(seen.first).toBeLessThanOrEqual(445)
  }
  await page.setViewportSize({ width: 390, height: 844 })
  await expect(page.locator('.strip-panel .spark:visible')).toHaveCount(3)
  const second = await page.locator('[data-qa-player-group]').nth(1).boundingBox()
  expect(second!.y + 60).toBeLessThan(844)
})

test('number, position, height and class stay on one line', async ({ page }) => {
  await page.goto('/#/')
  await expect(page.locator('.rankings tbody tr')).toHaveCount(17)
  const wrapped: string[] = []
  for (const [width, height] of SIZES) {
    await page.setViewportSize({ width, height })
    await settle(page)
    wrapped.push(...(await page.locator('.rankings .who small, .phone-list .who small').evaluateAll((e) => e.filter((x) => {
      const range = document.createRange()
      range.selectNodeContents(x)
      const tops = [...range.getClientRects()].map((r) => r.top)
      return !x.textContent!.includes('Inactive') && Math.max(...tops) - Math.min(...tops) > 4
    }).map((x) => x.textContent!))).map((t) => `${width}: ${t}`))
  }
  expect(wrapped).toEqual([])
})

test('the lineup builder fits, full and empty, with large text too', async ({ page }) => {
  await page.goto('/#/lineups')
  await expect(page.locator('.half-court .spot')).toHaveCount(6)
  await everySize(page, 'lineups, empty')
  await page.getByRole('button', { name: '6-2' }).click()
  await page.getByRole('button', { name: 'Balanced', exact: true }).click()
  await everySize(page, 'lineups, 6-2')
  await page.setViewportSize({ width: 390, height: 844 })
  await page.getByRole('button', { name: /^Libero/ }).first().click()
  await everySize(page, 'choose a player', DIALOG_SIZES)
  await page.getByRole('dialog').getByRole('button', { name: 'Close' }).click()
  await page.getByRole('button', { name: 'Who can play' }).click()
  await everySize(page, 'who can play', DIALOG_SIZES)
  await page.getByRole('dialog').getByRole('button', { name: 'Close' }).click()
  await page.evaluate(() => { document.documentElement.style.fontSize = '200%' })
  await everySize(page, 'lineups, text doubled', [[320, 800], [390, 844], [750, 900]])
})

test('scouting fits before a report is imported', async ({ page }) => {
  await page.goto('/#/scouting')
  await expect(page.getByRole('heading', { name: 'Drop a VolleyMetrics' })).toBeVisible()
  await everySize(page, 'scouting, empty')
})

for (const view of ['1-Page Scout', 'Heat Maps', 'Full Stats']) {
  test(`scouting fits: ${view}, with large text too`, async ({ page }) => {
    test.slow() // The iPad engine redraws the court slowly, and this does it at more than 40 sizes.
    await page.goto('/#/scouting')
    await page.locator('input[type=file]').setInputFiles({ name: 'demo.pdf', mimeType: 'application/pdf', buffer: scoutingPdf() })
    await expect(page.getByRole('heading', { name: 'Northside College' })).toBeVisible()
    await page.getByRole('button', { name: view, exact: true }).click()
    if (view !== 'Heat Maps') {
      await page.getByRole('button', { name: '1-Page Scout', exact: true }).click()
      await page.getByRole('button', { name: 'Add their roster' }).click()
      await page.getByLabel('Roster page').fill(`OH/OPP 6'10"\n9\nMaximiliano Featherstonehaugh-Worthington\nFreshman\nOH 6'2"\n14\nTest Bravo\nJunior`)
      await page.getByRole('button', { name: 'Save roster' }).click()
      await expect(page.getByRole('heading', { name: 'Gone (1)' })).toBeVisible()
      await page.getByRole('button', { name: view, exact: true }).click()
    }
    await everySize(page, `scouting, ${view}`)
    await page.evaluate(() => { document.documentElement.style.fontSize = '200%' })
    await everySize(page, `scouting, ${view}, text doubled`, [[320, 800], [390, 844], [750, 900]])
    if (view !== '1-Page Scout') return
    await page.getByRole('button', { name: 'Rename set calls' }).click()
    await everySize(page, 'renaming set calls, text doubled', [[320, 800], [390, 844], [750, 900]])
  })
}
