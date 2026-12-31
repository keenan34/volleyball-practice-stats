import { useEffect, useRef } from 'react'

/** Shows a slideshow saved as a web page, so its own buttons work. It runs alone: no app data, no sign-in, no internet. */
export function DeckFrame({ html }: { html: string }) {
  const frame = useRef<HTMLIFrameElement>(null)
  useEffect(() => {
    const ready = (e: MessageEvent) => {
      const el = frame.current
      if (!el?.contentWindow || e.source !== el.contentWindow || e.data !== 'deck-ready') return
      // The sandbox has no address of its own to name here. Only this frame receives it.
      el.contentWindow.postMessage(html, '*')
      el.focus({ preventScroll: true }) // So the arrow keys work at once.
    }
    addEventListener('message', ready)
    return () => removeEventListener('message', ready)
  }, [html])
  return <iframe ref={frame} className="deck-frame" title="Slideshow" src="/deck-frame.html" sandbox="allow-scripts" allow="fullscreen" />
}
