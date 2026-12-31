import { test } from '@playwright/test'
import { scoutingPdf } from '../fixtures/scoutingPdf'
for (const v of ['1-Page Scout', 'Heat Maps']) test(`diag ${v}`, async ({ page }) => {
  test.setTimeout(170000)
  await page.goto('/#/scouting')
  await page.locator('input[type=file]').setInputFiles({ name: 'd.pdf', mimeType: 'application/pdf', buffer: scoutingPdf() })
  await page.getByRole('button', { name: v, exact: true }).click(); await page.waitForTimeout(300)
  const css: Record<string, string> = { all: 'x{}', noCard: '.scout-court-card{display:none!important}', noSvg: '.scout-court-svg{display:none!important}', noSvgText: '.scout-court-svg text{display:none!important}', noDash: '.scout-court-svg line{stroke-dasharray:none!important}', noCanvas: '.scout-heat-canvas{display:none!important}', noClip: '.scout-court-stage{overflow:visible!important;border-radius:0!important}', noTables: '.scout-table-wrap{display:none!important}', noScroll: '.scout-table-wrap{overflow:visible!important;-webkit-overflow-scrolling:auto!important}', again: 'x{}' }
  for (const [name, content] of Object.entries(css)) {
    const tag = await page.addStyleTag({ content }); let resize = 0, layout = 0, frames = 0
    for (const w of [1440, 1180, 820, 390, 750, 1024]) {
      let t = Date.now(); await page.setViewportSize({ width: w, height: 800 }); resize += Date.now() - t
      t = Date.now(); await page.evaluate(() => document.body.getBoundingClientRect().height); layout += Date.now() - t
      t = Date.now(); await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))); frames += Date.now() - t
    }
    const t = Date.now(); await page.evaluate(() => scrollTo(0, 400)); await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))))
    console.log(`DIAG ${v} | ${name} | resize ${resize} layout ${layout} frames ${frames} scroll ${Date.now() - t}`)
    await tag.evaluate((e) => (e as Element).remove())
  }
})
