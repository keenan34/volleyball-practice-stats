import { useEffect, useRef, type CSSProperties, type ReactNode } from 'react'

/** The number, or initials for a player without one. */
export const jerseyText = (number: string, label: string): string =>
  number || label.split(/\s+/).map((w) => w[0]).join('').slice(0, 2).toUpperCase()

export const Jersey = ({ number, label }: { number: string; label: string }) => (
  <span className="jersey" aria-hidden="true">
    {jerseyText(number, label)}
  </span>
)

/** The player's photo, or their number plate without one. The name is always beside it. */
export const Face = ({ photo, number, label }: { photo?: string; number: string; label: string }) =>
  photo ? <img className="face" src={photo} alt="" width={56} height={56} /> : <Jersey number={number} label={label} />

export function PageHead({
  title, sub, photo, photoName, children,
}: { title: string; sub?: string; photo?: string; photoName?: string; children?: ReactNode }) {
  return (
    <header className={`page-head${photo ? ' with-photo' : ''}`}>
      <div className="page-head-in">
        <a className="wordmark" href="#/">LFC Volleyball</a>
        <h1>{title}</h1>
        {sub && <p>{sub}</p>}
        <nav>{children}</nav>
        {photo && <img className="portrait" src={photo} alt="" style={{ viewTransitionName: photoName } as CSSProperties} />}
      </div>
    </header>
  )
}

export function Confirm({
  title, action, onConfirm, onCancel, children,
}: { title: string; action: string; onConfirm: () => void; onCancel: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => ref.current?.showModal(), [])
  return (
    <dialog ref={ref} aria-labelledby="confirm-title" onCancel={onCancel}>
      <h2 id="confirm-title">{title}</h2>
      {children}
      <div className="actions">
        <button onClick={onCancel}>Cancel</button>
        <button className="primary" onClick={onConfirm}>{action}</button>
      </div>
    </dialog>
  )
}

export function Missing({ error }: { error?: string | null }) {
  return (
    <>
      <PageHead title="Not found" />
      <main className="page">
        <p className="alert" role="alert">{error ?? 'That practice was not found on this device.'}</p>
      </main>
    </>
  )
}
