import { flushSync } from 'react-dom'

/**
 * Changes the page inside a view transition: anything with the same view-transition-name slides to its new
 * place and the rest fades. Browsers without it, and people who ask for less motion, just get the change.
 */
export function move(change: () => void): void {
  if (!('startViewTransition' in document) || document.hidden || matchMedia('(prefers-reduced-motion: reduce)').matches) {
    change()
    return
  }
  const t = document.startViewTransition(() => flushSync(change))
  t.ready.catch(() => {}) // Skipped because another change came first.
  t.finished.catch(() => {})
}
