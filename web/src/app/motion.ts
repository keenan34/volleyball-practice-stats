import { flushSync } from 'react-dom'

const root = document.documentElement

/** True while the browser is moving things between two views, so nothing plays its entrance twice. */
export const isMoving = (): boolean => root.classList.contains('moving')

/**
 * Changes the page inside a view transition: anything with the same view-transition-name slides to its new
 * place and the rest fades. Browsers without it, and people who ask for less motion, just get the change.
 */
export function move(change: () => void): void {
  if (!('startViewTransition' in document) || document.hidden || matchMedia('(prefers-reduced-motion: reduce)').matches) {
    change()
    return
  }
  root.classList.add('moving')
  const t = document.startViewTransition(() => flushSync(change))
  current = t
  t.ready.catch(() => {}) // Skipped because another change came first.
  t.finished.catch(() => {}).finally(() => {
    if (current === t) root.classList.remove('moving')
  })
}
let current: ViewTransition | null = null
