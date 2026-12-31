import type { PDFDocumentProxy, RenderTask } from 'pdfjs-dist'
import { useEffect, useRef, useState } from 'react'
import { message } from '../app/hooks'
import { Icon } from '../app/Icon'
import { loadPdfjs } from '../app/pdfjs'

/** Each slide gets its own mark, until they would be too thin to tap. */
const MARKS = 24

/** Shows a PDF one page at a time. Arrow keys, the marks, a swipe or a tap on the slide move through it. */
export function SlideViewer({ pdf }: { pdf: Uint8Array }) {
  const [doc, setDoc] = useState<PDFDocumentProxy | null>(null)
  const [page, setPage] = useState(1)
  const [error, setError] = useState<string | null>(null)
  const [width, setWidth] = useState(0)
  const [full, setFull] = useState(false)
  const frame = useRef<HTMLDivElement>(null)
  const stage = useRef<HTMLButtonElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const touch = useRef<{ x: number; y: number } | null>(null)
  const last = doc?.numPages ?? 1
  const toggleFull = () => void (document.fullscreenElement ? document.exitFullscreen() : frame.current?.requestFullscreen())

  useEffect(() => {
    let current = true
    let close: (() => void) | undefined
    void (async () => {
      const pdfjs = await loadPdfjs()
      if (!current) return
      // The reader takes the bytes it is given, so it gets a copy.
      const task = pdfjs.getDocument({ data: pdf.slice(), verbosity: 0 })
      close = () => void task.destroy()
      const opened = await task.promise
      if (current) setDoc(opened)
    })().catch((e: unknown) => { if (current) setError(`Could not open the slideshow. ${message(e)}`) })
    return () => {
      current = false
      close?.()
    }
  }, [pdf])

  useEffect(() => {
    const el = stage.current!
    const watch = new ResizeObserver(() => setWidth(el.clientWidth))
    watch.observe(el)
    const changed = () => setFull(document.fullscreenElement === frame.current)
    document.addEventListener('fullscreenchange', changed)
    return () => {
      watch.disconnect()
      document.removeEventListener('fullscreenchange', changed)
    }
  }, [])

  useEffect(() => {
    const press = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey || document.querySelector('dialog[open]')) return
      if (e.key === 'ArrowRight' || e.key === 'PageDown') setPage((p) => Math.min(last, p + 1))
      else if (e.key === 'ArrowLeft' || e.key === 'PageUp') setPage((p) => Math.max(1, p - 1))
      else if (e.key === 'Home') setPage(1)
      else if (e.key === 'End') setPage(last)
      else return
      e.preventDefault()
    }
    addEventListener('keydown', press)
    return () => removeEventListener('keydown', press)
  }, [last])

  useEffect(() => {
    if (!doc || width === 0) return
    let current = true
    let task: RenderTask | undefined
    void (async () => {
      const p = await doc.getPage(page)
      if (!current) return
      const size = p.getViewport({ scale: 1 })
      const viewport = p.getViewport({ scale: (Math.min(width, 1920) * Math.min(devicePixelRatio, 2)) / size.width })
      // Drawn aside first, so the slide on screen never flashes empty.
      const next = document.createElement('canvas')
      next.width = Math.round(viewport.width)
      next.height = Math.round(viewport.height)
      task = p.render({ canvas: next, viewport })
      await task.promise
      const shown = canvas.current
      if (!current || !shown) return
      shown.width = next.width
      shown.height = next.height
      shown.getContext('2d')!.drawImage(next, 0, 0)
      shown.dataset.page = String(page)
    })().catch((e: unknown) => { if (current) setError(`Could not show this slide. ${message(e)}`) })
    return () => {
      current = false
      task?.cancel()
    }
  }, [doc, page, width])

  return (
    <div className="slides" ref={frame}>
      {error && <p className="alert" role="alert">{error}</p>}
      <button type="button" className="slide-stage" ref={stage} aria-label={doc ? `Slide ${page} of ${last}. Next slide` : 'Opening the slideshow'}
        onTouchStart={(e) => { touch.current = e.touches.length === 1 ? { x: e.touches[0]!.clientX, y: e.touches[0]!.clientY } : null }}
        onTouchEnd={(e) => {
          const from = touch.current
          touch.current = null
          if (!from) return
          const dx = e.changedTouches[0]!.clientX - from.x
          if (Math.abs(dx) < 50 || Math.abs(dx) < 2 * Math.abs(e.changedTouches[0]!.clientY - from.y)) return
          e.preventDefault() // A swipe is not also a tap.
          setPage((p) => Math.max(1, Math.min(last, p + (dx < 0 ? 1 : -1))))
        }}
        onClick={() => setPage((p) => Math.min(last, p + 1))}>
        <canvas ref={canvas} />
      </button>
      <div className="slide-bar">
        <button type="button" className="square" aria-label="Previous slide" disabled={page <= 1} onClick={() => setPage(page - 1)}><Icon name="left" size={22} /></button>
        <div className="slide-marks">
          {last <= MARKS ? Array.from({ length: last }, (_, i) => (
            <button type="button" key={i} aria-label={`Go to slide ${i + 1}`} aria-current={page === i + 1 || undefined} onClick={() => setPage(i + 1)}><i /></button>
          )) : <progress max={last} value={page} aria-label="Progress" />}
        </div>
        <button type="button" className="square" aria-label="Next slide" disabled={page >= last} onClick={() => setPage(page + 1)}><Icon name="right" size={22} /></button>
        <span role="status">{doc ? <>{page} / {last}</> : 'Opening…'}</span>
        {document.fullscreenEnabled && (
          <button type="button" className="square" aria-label={full ? 'Exit full screen' : 'Full screen'} onClick={toggleFull}><Icon name={full ? 'close' : 'full'} size={22} /></button>
        )}
      </div>
    </div>
  )
}
