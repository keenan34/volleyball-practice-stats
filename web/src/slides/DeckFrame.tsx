import { useEffect, useRef, useState } from 'react'
import { Icon } from '../app/Icon'

/** Shows a slideshow saved as a web page, so its own buttons work. It runs alone: no app data, no sign-in, no internet. */
export function DeckFrame({ html }: { html: string }) {
  const box = useRef<HTMLDivElement>(null)
  const frame = useRef<HTMLIFrameElement>(null)
  // Fills the window by itself, because iPhones have no full screen and some browsers refuse it.
  const [filled, setFilled] = useState(false)
  const [native, setNative] = useState(false)
  // Set from asking to leave full screen until the browser says it has. Holds what to do then.
  const leaving = useRef<(() => void) | null>(null)

  const toggle = () => {
    if (filled) {
      setFilled(false)
      if (document.fullscreenElement) {
        leaving.current = () => {}
        void document.exitFullscreen().catch(() => { leaving.current = null })
      }
    } else {
      setFilled(true)
      // Asked at once when possible, since Safari only allows it straight after a tap.
      const enter = () => void box.current?.requestFullscreen?.().catch(() => {})
      if (leaving.current) leaving.current = enter
      else enter()
    }
    frame.current?.focus({ preventScroll: true })
  }
  const latest = useRef(toggle)
  useEffect(() => { latest.current = toggle })

  useEffect(() => {
    const heard = (e: MessageEvent) => {
      const el = frame.current
      if (!el?.contentWindow || e.source !== el.contentWindow) return
      if (e.data === 'deck-full') return latest.current()
      if (e.data !== 'deck-ready') return
      // The sandbox has no address of its own to name here. Only this frame receives it.
      el.contentWindow.postMessage(html, '*')
      el.focus({ preventScroll: true }) // So the arrow keys work at once.
    }
    const changed = () => {
      const on = document.fullscreenElement === box.current
      setNative(on)
      const next = leaving.current
      leaving.current = null
      if (on) setFilled(true)
      else if (next) next()
      else setFilled(false)
    }
    const escape = (e: KeyboardEvent) => { if (e.key === 'Escape') setFilled(false) }
    addEventListener('message', heard)
    addEventListener('keydown', escape)
    document.addEventListener('fullscreenchange', changed)
    return () => {
      removeEventListener('message', heard)
      removeEventListener('keydown', escape)
      document.removeEventListener('fullscreenchange', changed)
    }
  }, [html])

  useEffect(() => {
    document.documentElement.classList.toggle('deck-open', filled)
    return () => document.documentElement.classList.remove('deck-open')
  }, [filled])

  return (
    <div className="stack">
      <div className={`deck${filled ? ' filled' : ''}`} ref={box}>
        <iframe ref={frame} title="Slideshow" src="/deck-frame.html" sandbox="allow-scripts" />
        {filled && !native && <button type="button" className="square" aria-label="Exit full screen" onClick={toggle}><Icon name="close" size={22} /></button>}
      </div>
      <div><button type="button" onClick={toggle}><Icon name="full" />Full screen</button></div>
    </div>
  )
}
