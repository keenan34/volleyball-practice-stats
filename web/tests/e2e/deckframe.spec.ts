import { expect, test } from '@playwright/test'

test('a slideshow in the frame can use its buttons and ask for full screen', async ({ page }) => {
  await page.goto('/')
  await page.evaluate(() => {
    const deck = '<!doctype html><button onclick="this.textContent=\'Second\'">First</button><button onclick="try { document.documentElement.requestFullscreen(); this.textContent = \'Sent\' } catch (e) { this.textContent = e }">Full</button><p></p><script>document.querySelector(\'p\').textContent = document.compatMode</script>'
    const f = document.createElement('iframe')
    f.setAttribute('sandbox', 'allow-scripts')
    f.title = 'Slideshow'
    f.style.cssText = 'position:fixed;inset:0;width:100%;height:100%;z-index:9999'
    addEventListener('message', (e) => {
      if (e.source !== f.contentWindow) return
      if (e.data === 'deck-ready') f.contentWindow!.postMessage(deck, '*')
      if (e.data === 'deck-full') f.dataset.asked = 'yes'
    })
    f.src = '/deck-frame.html'
    document.body.append(f)
  })
  const inside = page.frameLocator('iframe[title=Slideshow]')
  await inside.getByRole('button', { name: 'First' }).click()
  await expect(inside.getByRole('button', { name: 'Second' })).toBeVisible()
  await expect(inside.locator('p')).toHaveText('CSS1Compat') // Still laid out by modern rules.
  await inside.getByRole('button', { name: 'Full' }).click()
  await expect(inside.getByRole('button').nth(1)).toHaveText('Sent')
  await expect(page.locator('iframe[title=Slideshow]')).toHaveAttribute('data-asked', 'yes')
})
