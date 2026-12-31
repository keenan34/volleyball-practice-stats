import { useCallback, useEffect, useState, useSyncExternalStore } from 'react'
import { flushSync } from 'react-dom'
import { move } from './motion'

export type Route =
  | { screen: 'practices' | 'roster' | 'lineups' | 'scouting' | 'new' | 'backup' | 'import' | 'team' | 'bring' | 'slides' }
  | { screen: 'review' | 'new-drill'; practiceId: string }
  | { screen: 'reports'; playerId: string | null; query: string }
  | { screen: 'live'; practiceId: string; drillId: string | null; showLog: boolean }

/** #/practice/:id, then optionally /review, /new-drill, or /drill/:id and /log. */
function parse(hash: string): Route {
  const [path = '', query = ''] = hash.split('?')
  const [, first, practiceId, view, drillId, panel] = path.split('/')
  // #/reports or #/reports/:playerId, with the filters after a question mark.
  if (first === 'reports') return { screen: 'reports', playerId: practiceId || null, query }
  if (first === 'practices' || first === 'roster' || first === 'lineups' || first === 'scouting' || first === 'new' || first === 'backup' || first === 'import' || first === 'team' || first === 'bring' || first === 'slides') {
    return { screen: first }
  }
  if (first === 'practice' && practiceId) {
    if (view === 'review' || view === 'new-drill') return { screen: view, practiceId }
    return { screen: 'live', practiceId, drillId: drillId || null, showLog: panel === 'log' }
  }
  // The app opens on everyone's numbers.
  return { screen: 'reports', playerId: null, query: 'view=players' }
}

export const go = (path: string): void => {
  location.hash = path
}

export function useRoute(): Route {
  const [hash, setHash] = useState(location.hash)
  useEffect(() => {
    let shown = location.hash
    const update = () => {
      const next = location.hash
      // Recording must never wait for an animation.
      const instant = parse(shown).screen === 'live' || parse(next).screen === 'live'
      const samePath = shown.split('?')[0] === next.split('?')[0]
      shown = next
      // A new screen starts at the top. Going back keeps the place the browser remembers.
      const isNew = !(history.state as { seen?: boolean } | null)?.seen
      if (isNew) history.replaceState({ seen: true }, '')
      const show = () => {
        flushSync(() => setHash(next))
        if (isNew && !samePath) scrollTo(0, 0)
      }
      if (instant) show()
      else move(show)
    }
    history.replaceState({ seen: true }, '')
    addEventListener('hashchange', update)
    return () => removeEventListener('hashchange', update)
  }, [])
  return parse(hash)
}

export function useMedia(query: string): boolean {
  const watch = useCallback((run: () => void) => {
    const m = matchMedia(query)
    m.addEventListener('change', run)
    return () => m.removeEventListener('change', run)
  }, [query])
  return useSyncExternalStore(watch, () => matchMedia(query).matches)
}

export const message = (error: unknown): string =>
  error instanceof Error ? error.message : String(error)

/** Loads data and reports failure instead of leaving a blank screen. `load` must be stable. */
export function useLoad<T>(load: () => Promise<T>) {
  const [data, setData] = useState<T>()
  const [error, setError] = useState<string | null>(null)
  const [version, setVersion] = useState(0)
  useEffect(() => {
    let current = true
    load().then(
      (value) => {
        if (!current) return
        setData(() => value)
        setError(null)
      },
      (e: unknown) => current && setError(message(e)),
    )
    return () => {
      current = false
    }
  }, [load, version])
  const reload = useCallback(() => setVersion((v) => v + 1), [])
  return { data, error, reload }
}

/** Keeps the screen on while recording, where the browser allows it. */
export function useWakeLock(): void {
  useEffect(() => {
    let lock: WakeLockSentinel | undefined
    let stopped = false
    const acquire = async () => {
      if (document.visibilityState !== 'visible' || !('wakeLock' in navigator)) return
      try {
        const next = await navigator.wakeLock.request('screen')
        if (stopped) void next.release()
        else lock = next
      } catch {
        // Low battery or an unsupported browser. Recording still works.
      }
    }
    void acquire()
    document.addEventListener('visibilitychange', acquire)
    return () => {
      stopped = true
      document.removeEventListener('visibilitychange', acquire)
      void lock?.release()
    }
  }, [])
}

function useExclusive(name: string): boolean {
  const [held, setHeld] = useState(!('locks' in navigator))
  useEffect(() => {
    if (!('locks' in navigator)) return
    const cancel = new AbortController()
    let release: (() => void) | undefined
    navigator.locks
      .request(name, { signal: cancel.signal }, () => {
        if (cancel.signal.aborted) return
        setHeld(true)
        return new Promise<void>((resolve) => {
          release = resolve
        })
      })
      .catch(() => {}) // Aborted while waiting.
    return () => {
      cancel.abort()
      release?.()
      setHeld(false)
    }
  }, [name])
  return held
}

const lockName = (practiceId: string) => `recording-${practiceId}`

/** Only one tab may record into a practice. Others wait until it closes. */
export const useRecordingLock = (practiceId: string): boolean => useExclusive(lockName(practiceId))

/** Runs a change to a whole practice, unless another tab is recording into it. */
export async function whileNotRecording<T>(practiceId: string, run: () => Promise<T>): Promise<T> {
  if (!('locks' in navigator)) return run()
  return navigator.locks.request(lockName(practiceId), { ifAvailable: true }, (lock) => {
    if (!lock) throw new Error('This practice is open in another tab. Close it there first.')
    return run()
  })
}

/** Runs unless something is recording into the practice, and says whether it ran. */
export async function tryWhileNotRecording(practiceId: string, run: () => Promise<void>): Promise<boolean> {
  if (!('locks' in navigator)) {
    if (location.hash.startsWith(`#/practice/${practiceId}`) && !location.hash.endsWith('/review')) return false
    await run()
    return true
  }
  return navigator.locks.request(lockName(practiceId), { ifAvailable: true }, async (lock) => {
    if (lock) await run()
    return lock !== null
  })
}

export type OfflineState = 'preparing' | 'ready' | 'unavailable'

/** Registers the offline worker. A new version waits until the user accepts it. */
export function useAppShell() {
  const [offline, setOffline] = useState<OfflineState>('preparing')
  const [waiting, setWaiting] = useState<ServiceWorker | null>(null)
  useEffect(() => {
    if (!import.meta.env.PROD || !('serviceWorker' in navigator)) {
      setOffline('unavailable')
      return
    }
    let registration: ServiceWorkerRegistration | undefined
    const check = () => {
      if (document.visibilityState === 'visible') registration?.update().catch(() => {})
    }
    navigator.serviceWorker
      .register('/sw.js', { updateViaCache: 'none' })
      .then((reg) => {
        registration = reg
        const watch = (worker: ServiceWorker | null) => {
          worker?.addEventListener('statechange', () => {
            if (worker.state === 'installed' && reg.active) setWaiting(worker)
          })
        }
        if (reg.waiting && reg.active) setWaiting(reg.waiting)
        watch(reg.installing)
        reg.addEventListener('updatefound', () => watch(reg.installing))
        document.addEventListener('visibilitychange', check)
        return navigator.serviceWorker.ready
      })
      .then(() => setOffline('ready'))
      .catch(() => setOffline('unavailable'))
    return () => document.removeEventListener('visibilitychange', check)
  }, [])

  const applyUpdate = useCallback(() => {
    if (!waiting) return
    // On a first visit nothing holds the new worker back, so it may already be active.
    if (waiting.state === 'activated') return location.reload()
    // Reload this tab only. A tab that is recording keeps its current version.
    waiting.addEventListener('statechange', () => {
      if (waiting.state === 'activated') location.reload()
    })
    waiting.postMessage({ type: 'SKIP_WAITING' })
  }, [waiting])

  return { offline, updateReady: waiting !== null, applyUpdate }
}
