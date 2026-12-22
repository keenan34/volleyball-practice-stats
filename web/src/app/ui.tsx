import { useEffect, useRef, type ReactNode } from 'react'

/** The number, or initials for a player without one. */
export const jerseyText = (number: string, label: string): string =>
  number || label.split(/\s+/).map((w) => w[0]).join('').slice(0, 2).toUpperCase()

export const Jersey = ({ number, label }: { number: string; label: string }) => (
  <span className="jersey" aria-hidden="true">
    {jerseyText(number, label)}
  </span>
)

export function PageHead({ title, sub, children }: { title: string; sub?: string; children?: ReactNode }) {
  return (
    <header className="page-head">
      <div className="page-head-in">
        <a className="wordmark" href="#/">LFC Volleyball</a>
        <h1>{title}</h1>
        {sub && <p>{sub}</p>}
        <nav>{children}</nav>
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
