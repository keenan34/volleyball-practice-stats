// Draws the link preview and app icons into public/. Run from web/: node scripts/brand-images.mjs
import { readFileSync, writeFileSync } from 'node:fs'
import { chromium } from '@playwright/test'

// One third of the ball, turned three times. Keep it the same as Ball in src/app/Icon.tsx.
const third = 'M16 16A11.5 11.5 0 0 0 31.78 18.69M9.71 18.75A17 17 0 0 0 22.89 30.34'
const ball = (style = '', line = 1.5) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"${style && ` style="${style}"`}><clipPath id="c"><circle cx="16" cy="16" r="15"/></clipPath><circle cx="16" cy="16" r="15" fill="#e31937"/><g clip-path="url(#c)" fill="none" stroke="#fff" stroke-width="${line}">${[0, 120, 240].map((a) => `<path d="${third}" transform="rotate(${a} 16 16)"/>`).join('')}</g></svg>`
writeFileSync('public/favicon.svg', ball())

const font = (name) => `data:font/woff2;base64,${readFileSync(`node_modules/@fontsource-variable/${name}`).toString('base64')}`
const page = await (await chromium.launch({ channel: 'chrome' })).newPage()
async function draw(file, width, height, body) {
  await page.setViewportSize({ width, height })
  await page.setContent(`<style>
    @font-face { font-family: Mark; src: url(${font('big-shoulders/files/big-shoulders-latin-wght-normal.woff2')}); font-weight: 100 900 }
    @font-face { font-family: Text; src: url(${font('inter/files/inter-latin-wght-normal.woff2')}); font-weight: 100 900 }
    * { margin: 0 } body { position: relative; width: ${width}px; height: ${height}px; overflow: hidden; background: #0b0b0c; color: #fff } svg { position: absolute }
  </style>${body}`)
  await page.evaluate(() => document.fonts.ready)
  await page.screenshot({ path: `public/${file}` })
}
await draw('link-preview.png', 1200, 630, `
  ${ball('width: 760px; right: -150px; top: -65px; rotate: -14deg', 0.9)}
  <div style="position: absolute; left: 76px; top: 128px">
    <div style="font: 900 300px/0.86 Mark; margin-left: -14px; transform: skewX(-9deg); transform-origin: 0 100%; letter-spacing: -4px">LFC</div>
    <div style="font: 700 64px/1.1 Text; letter-spacing: -3px; margin-top: 34px">Volleyball</div>
    <div style="font: 500 34px/1.3 Text; letter-spacing: -0.8px; color: #bdbec5; margin-top: 8px">Practice stats</div>
  </div>`)
// Android may crop icons to a circle, so the ball stays inside the middle 80%.
for (const [file, size] of [['apple-touch-icon.png', 180], ['icon-192.png', 192], ['icon-512.png', 512]]) {
  await draw(file, size, size, ball(`width: 76%; left: 12%; top: 12%`))
}
await page.context().browser().close()
