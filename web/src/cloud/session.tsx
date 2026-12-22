import { liveQuery } from 'dexie'
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { message, tryWhileNotRecording } from '../app/hooks'
import { DexiePracticeRepository } from '../storage/dexieRepository'
import { SyncEngine } from './sync'
import { AccessDenied, Offline, type Member } from './types'

const TEAM_DB = 'lfc-team'
const MEMBER = 'lfc-member'
const LOCAL = 'lfc-local-only'
/** Reports listen for this, so team changes appear without leaving the screen. */
export const TEAM_DATA_EVENT = 'team-data'

const firebase = () => import('./firebase')

export type SyncState = { kind: 'working' | 'done' | 'offline' | 'sign-in' } | { kind: 'error'; text: string }

export interface TeamSession {
  /** null while using the app without signing in. */
  member: Member | null
  /** Admins manage the roster, targets, imports and people. Without a team there is nobody to restrict. */
  canManage: boolean
  sync: SyncState
  pending: number
  /** Goes up whenever team changes arrive. */
  version: number
  syncNow: () => void
  signOut: () => Promise<void>
  /** From the no-sign-in mode back to the sign-in screen. */
  chooseSignIn: () => void
}

const Context = createContext<TeamSession | null>(null)
export const useTeam = (): TeamSession => useContext(Context)!

type Phase =
  | { at: 'opening' }
  | { at: 'local' }
  | { at: 'signed-out'; error?: string }
  | { at: 'refused'; email: string }
  | { at: 'unreachable'; text: string }
  | { at: 'member'; member: Member }

function cachedMember(): Member | null {
  try {
    const m = JSON.parse(localStorage.getItem(MEMBER) ?? 'null') as Member | null
    return m && (m.role === 'admin' || m.role === 'coach') ? m : null
  } catch {
    return null
  }
}

export function SessionProvider({
  children, gate,
}: { children: (repository: DexiePracticeRepository) => ReactNode; gate: (g: GateProps) => ReactNode }) {
  const [phase, setPhase] = useState<Phase>(() => {
    if (localStorage.getItem(LOCAL)) return { at: 'local' }
    const member = cachedMember()
    // Opens at once, offline too. Access is checked again as soon as there is a connection.
    return member ? { at: 'member', member } : { at: 'opening' }
  })
  const isLocal = phase.at === 'local'
  const repository = useMemo(
    () => (isLocal ? new DexiePracticeRepository() : new DexiePracticeRepository(TEAM_DB, true)),
    [isLocal],
  )
  const [sync, setSync] = useState<SyncState>({ kind: 'working' })
  const [pending, setPending] = useState(0)
  const [version, setVersion] = useState(0)
  const ready = useRef(false)
  const running = useRef(false)
  const member = phase.at === 'member' ? phase.member : null

  const refuse = useCallback(async (email: string) => {
    ready.current = false
    localStorage.removeItem(MEMBER)
    // Someone removed from the team keeps nothing, unless reps here were never uploaded.
    if ((await repository.db.outbox.count()) === 0) await repository.db.delete()
    setPhase({ at: 'refused', email })
  }, [repository])

  /** Checks access with the server. */
  const enter = useCallback(async (email: string) => {
    const cached = cachedMember()
    try {
      const found = await (await firebase()).myMembership()
      if (!found) return await refuse(email)
      localStorage.setItem(MEMBER, JSON.stringify(found))
      setPhase((p) => (p.at === 'member' && JSON.stringify(p.member) === JSON.stringify(found) ? p : { at: 'member', member: found }))
    } catch (e) {
      if (e instanceof AccessDenied) return refuse(email)
      if (cached?.email !== email) return setPhase({ at: 'unreachable', text: message(e) })
    }
    ready.current = true
  }, [refuse])

  const syncNow = useCallback(async () => {
    // Said at once, even if an earlier attempt is still winding down.
    if (!navigator.onLine) return setSync((s) => (s.kind === 'sign-in' ? s : { kind: 'offline' }))
    if (!ready.current || running.current || document.visibilityState !== 'visible') return
    running.current = true
    try {
      setSync((s) => (s.kind === 'done' ? s : { kind: 'working' }))
      await repository.initialize()
      const engine = new SyncEngine(repository, (await firebase()).cloudStore, tryWhileNotRecording)
      const work = () => engine.run()
      // One tab at a time. Another tab's run covers this one, since they share storage.
      const result = 'locks' in navigator
        ? await navigator.locks.request('team-sync', { ifAvailable: true }, (lock) => (lock ? work() : null))
        : await work()
      if (result?.changed) {
        setVersion((v) => v + 1)
        dispatchEvent(new Event(TEAM_DATA_EVENT))
      }
      setSync({ kind: 'done' })
    } catch (e) {
      if (e instanceof Offline) setSync({ kind: 'offline' })
      else setSync({ kind: 'error', text: message(e) })
      if (e instanceof AccessDenied && member) void enter(member.email)
    } finally {
      running.current = false
    }
  }, [repository, member, enter])

  useEffect(() => {
    if (isLocal) return
    let stop: (() => void) | undefined
    let ended = false
    void (async () => {
      const cloud = await firebase()
      let error: string | undefined
      await cloud.finishSignIn().catch((e: unknown) => { error = `Sign-in did not finish. ${message(e)}` })
      if (ended) return
      stop = cloud.watchUser((email) => {
        if (email) return void enter(email).then(syncRef.current)
        ready.current = false
        // An expired sign-in must not stop a drill. Recording continues and uploads after signing in.
        if (cachedMember()) setSync({ kind: 'sign-in' })
        else setPhase((p) => (p.at === 'refused' ? p : { at: 'signed-out', error }))
      })
    })().catch((e: unknown) => {
      if (!cachedMember()) setPhase({ at: 'unreachable', text: message(e) })
    })
    return () => {
      ended = true
      stop?.()
    }
  }, [isLocal, enter])

  const syncRef = useRef(syncNow)
  syncRef.current = syncNow
  useEffect(() => {
    if (!member) return
    const run = () => void syncRef.current()
    const timer = setInterval(run, 15_000)
    // Counted live, so the home screen never says everything is uploaded when it is not.
    const waiting = liveQuery(() => repository.db.outbox.count()).subscribe({ next: setPending, error: () => {} })
    // Moving between screens usually means something was just saved or is about to be read.
    const events = ['online', 'offline', 'hashchange', 'focus'] as const
    events.forEach((e) => addEventListener(e, run))
    document.addEventListener('visibilitychange', run)
    run()
    return () => {
      clearInterval(timer)
      waiting.unsubscribe()
      events.forEach((e) => removeEventListener(e, run))
      document.removeEventListener('visibilitychange', run)
    }
  }, [member, repository])

  const session: TeamSession = {
    member, canManage: member === null || member.role === 'admin', sync, pending, version,
    syncNow: () => void syncNow(),
    async signOut() {
      if (sync.kind !== 'sign-in') await syncNow()
      const left = await repository.db.outbox.count()
      if (left > 0) throw new Error('Some changes have not been uploaded yet. Connect to the internet and try again, so nothing is lost.')
      ready.current = false
      localStorage.removeItem(MEMBER)
      await (await firebase()).leave()
      await repository.db.delete()
      location.hash = ''
      location.reload()
    },
    chooseSignIn() {
      localStorage.removeItem(LOCAL)
      location.hash = ''
      location.reload()
    },
  }

  if (phase.at === 'member' || phase.at === 'local') {
    return <Context.Provider value={session}>{children(repository)}</Context.Provider>
  }
  return gate({
    phase,
    async signIn() {
      await (await firebase()).signIn()
    },
    async signInForTest(email) {
      await (await firebase()).signInForTest(email)
    },
    async switchAccount() {
      await (await firebase()).leave()
      setPhase({ at: 'signed-out' })
    },
    useWithoutSignIn() {
      localStorage.setItem(LOCAL, '1')
      setPhase({ at: 'local' })
    },
  })
}

export interface GateProps {
  phase: Exclude<Phase, { at: 'member' | 'local' }>
  signIn: () => Promise<void>
  signInForTest: (email: string) => Promise<void>
  switchAccount: () => Promise<void>
  useWithoutSignIn: () => void
}
