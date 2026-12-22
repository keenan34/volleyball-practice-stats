import { useCallback } from 'react'
import type { PracticeListItem, PracticeRepository } from '../storage/types'
import { useLoad, type OfflineState } from './hooks'
import { lastBackupAt } from './lastBackup'

const OFFLINE_TEXT: Record<OfflineState, string> = {
  preparing: 'Preparing for offline use…',
  ready: 'Ready to use offline',
  unavailable: 'Offline use is not available in this browser',
}

const needsInstall = (): boolean =>
  matchMedia('(pointer: coarse)').matches && !matchMedia('(display-mode: standalone)').matches

const part = (localDate: string, options: Intl.DateTimeFormatOptions): string =>
  new Date(`${localDate}T12:00:00Z`).toLocaleDateString('en-US', { timeZone: 'UTC', ...options })

export const formatDate = (localDate: string): string =>
  part(localDate, { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' })

export const repCount = (n: number): string => `${n} ${n === 1 ? 'rep' : 'reps'}`

function PracticeRow({ item }: { item: PracticeListItem }) {
  const { practice, drillNames, activeReps } = item
  const draft = practice.status === 'draft'
  return (
    <li>
      <a className={`practice${draft ? ' draft' : ''}`} href={`#/practice/${practice.id}${draft ? '' : '/review'}`}>
        <time dateTime={practice.localDate}>
          {part(practice.localDate, { month: 'short' })} <b>{part(practice.localDate, { day: 'numeric' })}</b>
        </time>
        <span className="practice-name">
          <strong>{drillNames.join(', ')}</strong>
          <span>{repCount(activeReps)}</span>
        </span>
        <span className="go">{draft ? 'Resume' : 'View report'}</span>
      </a>
    </li>
  )
}

export function HomeScreen({ repository, offline }: { repository: PracticeRepository; offline: OfflineState }) {
  const { data, error } = useLoad(useCallback(() => repository.listPractices(), [repository]))
  const drafts = data?.filter((i) => i.practice.status === 'draft') ?? []
  const finished = data?.filter((i) => i.practice.status === 'finished') ?? []
  const backedUp = lastBackupAt()
  return (
    <>
      <header className="masthead">
        <div className="masthead-in">
          <h1>LFC<br />Volleyball</h1>
          <a className="take-stats" href="#/new">Take stats</a>
          <nav>
            <a href="#/reports">Reports</a>
            <a href="#/roster">Roster</a>
            <a href="#/backup">Backup</a>
          </nav>
        </div>
      </header>
      <main className="page">
        {needsInstall() && (
          <p className="note">
            Before recording, tap Share, then Add to Home Screen, and open the app from there. Practices
            recorded in the browser may not appear in the installed app.
          </p>
        )}
        {error && <p className="alert" role="alert">{error}</p>}
        {drafts.length > 0 && (
          <section>
            <h2>In progress</h2>
            <ul className="practices">{drafts.map((i) => <PracticeRow key={i.practice.id} item={i} />)}</ul>
          </section>
        )}
        <section>
          <h2>Finished practices</h2>
          {data && finished.length === 0 && <p className="quiet">None yet. Finish a practice and its report appears here.</p>}
          <ul className="practices">{finished.map((i) => <PracticeRow key={i.practice.id} item={i} />)}</ul>
        </section>
        <footer className="quiet">
          <p>
            {backedUp
              ? `Last backup ${new Date(backedUp).toLocaleDateString('en-US', { month: 'long', day: 'numeric' })}. `
              : 'No backup yet. '}
            Practices are stored only on this device, so <a href="#/backup">back up</a> after every practice.
          </p>
          <p>{OFFLINE_TEXT[offline]} · Version {__BUILD__}</p>
        </footer>
      </main>
    </>
  )
}
