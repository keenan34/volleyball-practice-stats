import { readFileSync } from 'node:fs'
import { expect, it } from 'vitest'

const html = readFileSync('index.html', 'utf8')
const tag = (name: string) => new RegExp(`property="${name}" content="([^"]+)"`).exec(html)?.[1]

it('gives shared links a title, a description and a picture of the stated size', () => {
  const site = 'https://lfc-volleyball-stats.web.app/'
  expect(tag('og:title')).toBe('LFC Volleyball')
  expect(tag('og:description')).toBeTruthy()
  expect(tag('og:image')!.startsWith(site)).toBe(true)
  const png = readFileSync(`public/${tag('og:image')!.slice(site.length)}`)
  expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([Number(tag('og:image:width')), Number(tag('og:image:height'))])
  expect(png.length).toBeLessThan(600_000)
})
