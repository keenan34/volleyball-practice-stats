import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { practicesToBring } from '../cloud/BringScreen'
import { TEAM_DATA_EVENT, useTeam, type TeamSession } from '../cloud/session'
import { onOpenGuide, openGuide, ScoringGuide } from '../reports/ScoringGuide'
import type { DexiePracticeRepository } from '../storage/dexieRepository'
import { count } from './format'
import { useLoad, type OfflineState, type Route } from './hooks'
import { Ball, Icon } from './Icon'
import { lastBackupAt } from './lastBackup'

const OFFLINE_TEXT: Record<OfflineState, string> = {
  preparing: 'Preparing for offline use…', ready: 'Ready to use offline', unavailable: 'Offline use is not available in this browser',
}
const needsInstall = (): boolean => matchMedia('(pointer: coarse)').matches && !matchMedia('(display-mode: standalone)').matches

function syncText({ sync, pending }: TeamSession): string {
  const waiting = pending > 0 ? ` ${pending} ${pending === 1 ? 'change is' : 'changes are'} saved here and will upload later.` : ''
  if (sync.kind === 'offline') return `Offline.${waiting || ' Everything here is uploaded.'}`
  if (sync.kind === 'working') return 'Syncing with the team…'
  if (sync.kind === 'done') return pending > 0 ? `Syncing with the team…${waiting}` : 'Everything is saved to the team.'
  return 'Not synced. Practices are still saved on this device.'
}

const SECTION: Partial<Record<Route['screen'], string>> = {
  reports: 'analytics', practices: 'practices', new: 'practices', 'new-drill': 'practices', review: 'practices', roster: 'roster', lineups: 'lineups', scouting: 'scouting',
}
const LINKS = [
  { id: 'analytics', label: 'Analytics', href: '#/', icon: 'chart' }, { id: 'practices', label: 'Practices', href: '#/practices', icon: 'calendar' },
  { id: 'lineups', label: 'Lineups', href: '#/lineups', icon: 'court' }, { id: 'scouting', label: 'Scouting', href: '#/scouting', icon: 'target' },
  { id: 'roster', label: 'Roster', href: '#/roster', icon: 'team' },
] as const

/** The bar on every screen except recording, with anything the coach must know right now. */
export function Shell({ repository, route, offline, update, children }: {
  repository: DexiePracticeRepository; route: Route; offline: OfflineState; update: (() => void) | null; children: ReactNode
}) {
  const team = useTeam()
  const { member, canManage, sync } = team
  const [guide, setGuide] = useState(false)
  const menu = useRef<HTMLDivElement>(null)
  const { data, reload } = useLoad(useCallback(async () => ({
    drafts: (await repository.listPractices()).filter((i) => i.practice.status === 'draft').map((i) => i.practice.id),
    bring: member ? await practicesToBring(repository) : 0,
  }), [repository, member]))
  useEffect(() => onOpenGuide(() => setGuide(true)), [])
  // Every move may have started, finished or received a practice.
  useEffect(reload, [reload, route.screen])
  useEffect(() => {
    addEventListener(TEAM_DATA_EVENT, reload)
    return () => removeEventListener(TEAM_DATA_EVENT, reload)
  }, [reload])
  const drafts = data?.drafts ?? []
  const backedUp = lastBackupAt()
  const close = () => menu.current?.hidePopover?.()
  const main = route.screen === 'practices' || route.screen === 'reports'
  const starting = route.screen === 'practices' || route.screen === 'new'
  return (
    <>
      <a className="button skip" href="#main" onClick={(e) => { e.preventDefault(); document.getElementById('main')?.focus() }}>Skip to content</a>
      <header className="app-bar">
        <div className="bar-in">
          <a className="brand" href="#/" aria-label="LFC Volleyball"><Ball /><b>LFC</b><span>Volleyball</span></a>
          <nav className="main-nav" aria-label="Main">
            {LINKS.map((l) => <a key={l.id} href={l.href} aria-current={SECTION[route.screen] === l.id ? 'page' : undefined}><Icon name={l.icon} />{l.label}</a>)}
          </nav>
          <div className="bar-end">
            <button className="bare square help" aria-label="Scoring guide" title="Scoring guide" onClick={openGuide}><Icon name="help" size={21} /></button>
            <button className="bare square" aria-label="Menu" title="Menu" popoverTarget="app-menu"><Icon name="menu" size={21} /></button>
            {drafts.length === 0
              ? <a className="button primary" href="#/new"><Icon name="plus" />New practice</a>
              : <a className="button primary" href={drafts.length === 1 ? `#/practice/${drafts[0]}` : '#/practices'}><Icon name="play" />Resume practice</a>}
          </div>
        </div>
      </header>
      <div className="menu" id="app-menu" popover="auto" ref={menu}>
        <a href="#/team" onClick={close}>{member?.role === 'admin' ? 'Admin' : 'Account'}</a>
        <a href="#/backup" onClick={close}>Backup</a>
        {canManage && <a href="#/import" onClick={close}>Import Excel</a>}
        <button onClick={() => { close(); openGuide() }}>Scoring guide</button>
        <hr />
        {member ? <p data-testid="sync">{syncText(team)}</p> : <p>Not signed in. Practices stay on this device, so back up after each one.</p>}
        <p>{backedUp ? `Last backup ${new Date(backedUp).toLocaleDateString('en-US', { month: 'long', day: 'numeric' })}.` : 'No backup yet.'} {OFFLINE_TEXT[offline]}. Version {__BUILD__}.</p>
        {!member && <button onClick={team.chooseSignIn}>Sign in to share with the team</button>}
      </div>
      {update && <div className="update" role="status"><div><span>A new version is ready. Saved practices are kept.</span><button onClick={update}>Update now</button></div></div>}
      {member && sync.kind === 'offline' && <div className="status-line"><p>{syncText(team)}</p></div>}
      <div className="notices">
        {member && sync.kind === 'error' && <p className="alert" role="alert">Could not sync. Practices are still saved on this device. {sync.text}</p>}
        {member && sync.kind === 'sign-in' && (
          <p className="alert" role="alert">Your sign-in expired. Practices are still saved on this device. <button className="link" onClick={() => void import('../cloud/firebase').then((f) => f.signIn())}>Sign in to upload them</button></p>
        )}
        {main && !!data?.bring && <p className="note">{count(data.bring, 'practice')} on this device {data.bring === 1 ? 'was' : 'were'} recorded before you signed in. <a href="#/bring">Choose what to add</a></p>}
        {starting && needsInstall() && <p className="note">Add this app to your Home Screen before recording: tap Share, then Add to Home Screen. Practices recorded in the browser may not appear in the installed app.</p>}
      </div>
      {children}
      {guide && <ScoringGuide repository={repository} onClose={() => setGuide(false)} />}
    </>
  )
}
