import { useCallback } from 'react'
import { practicesToBring } from '../cloud/BringScreen'
import { useTeam, type TeamSession } from '../cloud/session'
import type { DexiePracticeRepository } from '../storage/dexieRepository'
import type { PracticeListItem } from '../storage/types'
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

function syncText({ sync, pending }: TeamSession): string {
  const waiting = pending > 0 ? ` ${pending} ${pending === 1 ? 'change is' : 'changes are'} saved here and will upload later.` : ''
  if (sync.kind === 'offline') return `Offline.${waiting || ' Everything here is uploaded.'}`
  if (sync.kind === 'working') return 'Syncing with the team…'
  if (sync.kind === 'done') return pending > 0 ? `Syncing with the team…${waiting}` : 'Everything is saved to the team.'
  return ''
}

export function HomeScreen({ repository, offline }: { repository: DexiePracticeRepository; offline: OfflineState }) {
  const { data, error } = useLoad(useCallback(() => repository.listPractices(), [repository]))
  const team = useTeam()
  const { member } = team
  const { data: toBring } = useLoad(
    useCallback(async () => (member ? practicesToBring(repository) : 0), [repository, member]),
  )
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
            {member && <a href="#/team">{member.role === 'admin' ? 'Admin' : 'Account'}</a>}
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
        {team.sync.kind === 'error' && member && (
          <p className="alert" role="alert">Could not sync. Practices are still saved on this device. {team.sync.text}</p>
        )}
        {team.sync.kind === 'sign-in' && member && (
          <p className="alert" role="alert">
            Your sign-in expired. Practices are still saved on this device.{' '}
            <button onClick={() => void import('../cloud/firebase').then((f) => f.signIn())}>Sign in to upload them</button>
          </p>
        )}
        {!!toBring && (
          <p className="note">
            {toBring} {toBring === 1 ? 'practice was' : 'practices were'} recorded on this device before you signed in.{' '}
            <a href="#/bring">Choose what to add to the team</a>
          </p>
        )}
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
            {member && <><span data-testid="sync">{syncText(team)}</span> </>}
            {backedUp
              ? `Last backup ${new Date(backedUp).toLocaleDateString('en-US', { month: 'long', day: 'numeric' })}. `
              : 'No backup yet. '}
            {!member && <>Practices are stored only on this device, so <a href="#/backup">back up</a> after every practice.</>}
          </p>
          {!member && <p>Not signed in. <button className="link" onClick={team.chooseSignIn}>Sign in to share with the team</button></p>}
          <p>{OFFLINE_TEXT[offline]} · Version {__BUILD__}</p>
        </footer>
      </main>
    </>
  )
}
