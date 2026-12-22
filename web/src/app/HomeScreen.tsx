import { useCallback, useState } from 'react'
import { practicesToBring } from '../cloud/BringScreen'
import { useTeam, type TeamSession } from '../cloud/session'
import type { DexiePracticeRepository } from '../storage/dexieRepository'
import { buildBoard, SKILLS, type Skill } from '../reports/board'
import { Court, SkillSwitch } from '../reports/Court'
import { scoreSessions, type Session } from '../reports/passing'
import { PracticeLane, TeamMeter } from '../reports/PracticeLane'
import { useReport } from '../reports/useReport'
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
  return (
    <li>
      <a className="practice draft" href={`#/practice/${practice.id}`}>
        <time dateTime={practice.localDate}>
          {part(practice.localDate, { month: 'short' })} <b>{part(practice.localDate, { day: 'numeric' })}</b>
        </time>
        <span className="practice-name">
          <strong>{drillNames.join(', ')}</strong>
          <span>{repCount(activeReps)}</span>
        </span>
        <span className="go">Resume</span>
      </a>
    </li>
  )
}

/** A finished practice, recorded here or on one day of the Excel sheet. */
function SessionRow({ session: s }: { session: Session }) {
  const m = { float: scoreSessions([s], { serveType: 'float' }), topspin: scoreSessions([s], { serveType: 'topspin' }) }
  return (
    <li>
      <a className="practice" href={s.source === 'app' ? `#/practice/${s.id}/review` : `#/reports?practice=${s.id}`}>
        {s.localDate
          ? <time dateTime={s.localDate}>{part(s.localDate, { month: 'short' })} <b>{part(s.localDate, { day: 'numeric' })}</b></time>
          : <span className="undated">No date</span>}
        <span className="practice-name">
          <strong>{s.source === 'excel' ? 'From Excel' : s.title}</strong>
          <span>{repCount(m.float.reps + m.topspin.reps)}</span>
        </span>
        <PracticeLane m={m} />
        <span className="go">View report</span>
      </a>
    </li>
  )
}

/** Where everyone stands, before opening a single report. */
function TeamNow({ repository }: { repository: DexiePracticeRepository }) {
  const { report } = useReport(repository, '')
  const [picked, setPicked] = useState<Skill>('topspin')
  if (!report) return null
  const boards = SKILLS.map((s) => buildBoard(s.skill, report)).filter((b) => b.entries.length > 0)
  const board = boards.find((b) => b.skill === picked) ?? boards[0]
  if (!board) return null
  const team = (serveType: 'float' | 'topspin') => scoreSessions(report.chosen, { serveType })
  return (
    <>
      <section>
        <h2>Who’s ahead</h2>
        <SkillSwitch skills={boards.map((b) => b.skill)} value={board.skill} onChange={setPicked} />
        <Court board={board} />
        <div className="next-links">
          <a className="button" href="#/reports?view=players">Rank everyone</a>
          <a className="button" href="#/reports?view=compare">Compare two players</a>
        </div>
      </section>
      {team('float').reps + team('topspin').reps > 0 && (
        <section>
          <h2>Team passing</h2>
          <div className="meters">
            <TeamMeter serve="float" m={team('float')} target={report.settings.targets.float} />
            <TeamMeter serve="topspin" m={team('topspin')} target={report.settings.targets.topspin} />
          </div>
        </section>
      )}
    </>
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
  const { report } = useReport(repository, '')
  const finished = [...(report?.sessions ?? [])].reverse()
  const backedUp = lastBackupAt()
  return (
    <>
      <header className="masthead">
        <div className="masthead-in">
          <h1>LFC<br />Volleyball</h1>
          <a className="take-stats" href="#/new">Take stats</a>
          <nav>
            <a href="#/reports?view=players">Reports</a>
            <a href="#/backup">Backup</a>
            <a href="#/team">{team.canManage ? 'Admin' : 'Account'}</a>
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
        <TeamNow repository={repository} />
        <section>
          <h2>Finished practices</h2>
          {finished.length > 0 && <p className="lane-key"><i className="dot float" /> Float <i className="dot topspin" /> Topspin <span>Averages from 0 to 3. Newest first.</span></p>}
          {report && finished.length === 0 && <p className="quiet">None yet. Finish a practice and its report appears here.</p>}
          <ul className="practices">{finished.map((s) => <SessionRow key={s.id} session={s} />)}</ul>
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
