import { useEffect, useRef, type ReactNode } from 'react'
import { Icon } from './Icon'

/** The number, or initials for a player without one. */
export const jerseyText = (number: string, label: string): string =>
  number || label.split(/\s+/).map((w) => w[0]).join('').slice(0, 2).toUpperCase()

/** The large number on the recording screen and in the rep log. */
export const Jersey = ({ number, label }: { number: string; label: string }) => (
  <span className="jersey" aria-hidden="true">{jerseyText(number, label)}</span>
)

/** The player's photo, or their number without one. The name is always beside it. */
export const Face = ({ photo, number, label }: { photo?: string; number: string; label: string }) =>
  photo ? <img className="face" src={photo} alt="" width={38} height={38} /> : <span className="face plate" aria-hidden="true">{jerseyText(number, label)}</span>

/** Every screen inside the app bar: a title, its actions, then the content. */
export function Page({ title, sub, actions, narrow, hideTitle, children }: {
  title: string; sub?: ReactNode; actions?: ReactNode; narrow?: boolean; /** Still read aloud, where the navigation already shows it. */ hideTitle?: boolean; children?: ReactNode
}) {
  useEffect(() => { document.title = `${title} | LFC Volleyball` }, [title])
  return (
    <main className={`page${narrow ? ' narrow' : ''}`} id="main" tabIndex={-1}>
      <div className="titlebar">
        <div className={hideTitle ? 'sr' : undefined}><h1>{title}</h1>{sub && <p>{sub}</p>}</div>
        {actions && <div className="actions">{actions}</div>}
      </div>
      {children}
    </main>
  )
}

export type Said = { text: string; bad?: boolean } | null
export const Note = ({ note, error }: { note?: Said; error?: string | null }) => {
  const text = error ?? note?.text
  if (!text) return null
  return error || note?.bad ? <p className="alert" role="alert">{text}</p> : <p className="note" role="status">{text}</p>
}

/** A dialog on a computer, nearly the whole screen on a phone. Closing it returns focus to whatever opened it. */
export function Sheet({ title, wide, full, onClose, children }: { title: string; wide?: boolean; full?: boolean; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const opener = document.activeElement
    if (!ref.current?.open) ref.current?.showModal()
    return () => { if (opener instanceof HTMLElement && opener.isConnected) opener.focus({ preventScroll: true }) }
  }, [])
  return (
    <dialog ref={ref} className={full ? 'full' : wide ? 'wide' : ''} aria-label={title}
      onCancel={(e) => { e.preventDefault(); onClose() }}
      onClick={(e) => { if (e.target === ref.current) onClose() }}>
      <div className="dialog-head"><h2>{title}</h2><button className="bare square" aria-label="Close" onClick={onClose}><Icon name="close" size={20} /></button></div>
      <div className="dialog-body">{children}</div>
    </dialog>
  )
}

export const Confirm = ({ title, action, onConfirm, onCancel, children }: {
  title: string; action: string; onConfirm: () => void; onCancel: () => void; children: ReactNode
}) => (
  <Sheet title={title} onClose={onCancel}>
    {children}
    <div className="actions">
      <button onClick={onCancel}>Cancel</button>
      <button className="primary" onClick={onConfirm}>{action}</button>
    </div>
  </Sheet>
)

export const Missing = ({ error }: { error?: string | null }) => (
  <Page title="Not found" narrow>
    <p className="alert" role="alert">{error ?? 'That practice was not found on this device.'}</p>
    <p><a href="#/practices">All practices</a></p>
  </Page>
)
