import { useCallback } from 'react'
import type { PracticeListItem, PracticeRepository } from '../storage/types'
import { useLoad, type OfflineState } from './hooks'

const OFFLINE_TEXT: Record<OfflineState, string> = {
  preparing: 'Preparing for offline use…',
  ready: 'Ready to use offline',
  unavailable: 'Offline use is not available in this browser',
}

const needsInstall = (): boolean =>
  matchMedia('(pointer: coarse)').matches && !matchMedia('(display-mode: standalone)').matches

export const formatDate = (localDate: string): string =>
  new Date(`${localDate}T12:00:00Z`).toLocaleDateString('en-US', {
    timeZone: 'UTC', weekday: 'short', month: 'short', day: 'numeric', year: 'numeric',
  })

function PracticeRow({ item }: { item: PracticeListItem }) {
  const { practice, drillNames, activeReps } = item
  const draft = practice.status === 'draft'
  return (
    <li className="card row">
      <div>
        <strong>{drillNames.join(', ')}</strong>
        <span className="muted">
          {formatDate(practice.localDate)} · {activeReps} {activeReps === 1 ? 'rep' : 'reps'}
        </span>
      </div>
      <a className={draft ? 'button primary' : 'button'} href={`#/practice/${practice.id}${draft ? '' : '/review'}`}>
        {draft ? 'Resume' : 'View report'}
      </a>
    </li>
  )
}

export function HomeScreen({ repository, offline }: { repository: PracticeRepository; offline: OfflineState }) {
  const { data, error } = useLoad(useCallback(() => repository.listPractices(), [repository]))
  const drafts = data?.filter((i) => i.practice.status === 'draft') ?? []
  const finished = data?.filter((i) => i.practice.status === 'finished') ?? []
  return (
    <main className="page">
      <header className="page-head">
        <h1>Practice stats</h1>
        <nav>
          <a className="button" href="#/roster">Roster</a>
          <a className="button primary" href="#/new">Take stats</a>
        </nav>
      </header>
      {needsInstall() && (
        <p className="notice">
          Before recording, tap Share, then Add to Home Screen, and open the app from there. Practices
          recorded in the browser may not appear in the installed app.
        </p>
      )}
      {error && <p className="alert" role="alert">{error}</p>}
      {drafts.length > 0 && (
        <section>
          <h2>In progress</h2>
          <ul className="list">{drafts.map((i) => <PracticeRow key={i.practice.id} item={i} />)}</ul>
        </section>
      )}
      <section>
        <h2>Finished practices</h2>
        {data && finished.length === 0 && <p className="muted">Finished practices will appear here.</p>}
        <ul className="list">{finished.map((i) => <PracticeRow key={i.practice.id} item={i} />)}</ul>
      </section>
      <footer className="muted">
        <p>{OFFLINE_TEXT[offline]}. Practices are stored only on this device, so export after every practice.</p>
        <p>Version {__BUILD__}</p>
      </footer>
    </main>
  )
}
