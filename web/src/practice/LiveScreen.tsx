import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { repCount } from '../app/format'
import { useLoad, useRecordingLock, useWakeLock } from '../app/hooks'
import { Jersey, Missing, Page, Sheet } from '../app/ui'
import { GRADES, scoreReps, SERVE_LABEL, type Grade } from '../scoring/scoring'
import type { Drill, PracticeRepository, Reception } from '../storage/types'
import { PasserPicker, type Person } from './PasserPicker'
import { DrillRecorder } from './recorder'
import { RepLog } from './RepLog'
import { ServeSwitch } from './ServeSwitch'

/** Two real passes by one player are never this close together, but a bounced finger is. */
const BOUNCE_MS = 300

interface Props {
  repository: PracticeRepository
  practiceId: string
  /** null opens the newest drill. */
  drillId: string | null
  showLog: boolean
}

export function LiveScreen(props: Props) {
  const held = useRecordingLock(props.practiceId)
  if (!held) {
    return (
      <Page title="Open in another tab" narrow actions={<a className="button" href="#/practices">Practices</a>}>
        <p role="status">This practice is open in another tab. Close it there and recording will continue here.</p>
      </Page>
    )
  }
  // Loads only after the lock is held, so it always starts from the latest saved reps.
  return <LiveLoader {...props} />
}

function LiveLoader({ repository, practiceId, drillId, showLog }: Props) {
  const load = useCallback(async () => {
    const bundle = await repository.getPractice(practiceId)
    const drill = drillId ? bundle?.drills.find((d) => d.id === drillId) : bundle?.drills.at(-1)
    if (!bundle || !drill) throw new Error('That practice was not found on this device.')
    if (bundle.practice.status === 'finished') return null
    const reps = bundle.receptions.filter((r) => r.drillId === drill.id)
    // Anyone on the roster can come in, and anyone already in this drill stays listed.
    const people = new Map<string, Person>(drill.lineup.map((e) => [e.playerId, { id: e.playerId, name: e.label, jersey: e.jersey }]))
    const status = new Map((await repository.listAvailability()).map((a) => [a.id, a.status]))
    for (const p of await repository.listPlayers()) {
      if (p.active || people.has(p.id)) people.set(p.id, { id: p.id, name: p.displayName, jersey: p.jersey, photo: p.photo, status: status.get(p.id) })
    }
    const number = (p: Person) => Number(p.jersey || 999)
    return { drill, people: [...people.values()].sort((a, b) => number(a) - number(b)), recorder: new DrillRecorder(repository, drill, reps) }
  }, [repository, practiceId, drillId])
  const { data, error } = useLoad(load)
  useEffect(() => {
    if (data === null) location.replace(`#/practice/${practiceId}/review`)
  }, [data, practiceId])
  if (error) return <Missing error={error} />
  if (!data) return <main className="page"><p className="opening">Opening drill…</p></main>
  return <LiveGrid {...data} repository={repository} practiceId={practiceId} startWithLog={showLog} />
}

function LiveGrid({
  repository, drill, people, recorder, practiceId, startWithLog,
}: {
  repository: PracticeRepository
  drill: Drill
  people: readonly Person[]
  recorder: DrillRecorder
  practiceId: string
  startWithLog: boolean
}) {
  const { reps, serveType, lineup, unsaved, error, lastEntry } = useSyncExternalStore(recorder.subscribe, recorder.getState)
  const [blocked, setBlocked] = useState(false)
  const [logOpen, setLogOpen] = useState(startWithLog)
  const [picking, setPicking] = useState(false)
  const [undone, setUndone] = useState<string | null>(null)
  const lastTap = useRef({ key: '', at: -Infinity })
  useWakeLock()

  useEffect(() => {
    if (unsaved === 0) {
      setBlocked(false)
      return
    }
    const warn = (event: BeforeUnloadEvent) => event.preventDefault()
    addEventListener('beforeunload', warn)
    return () => removeEventListener('beforeunload', warn)
  }, [unsaved])

  const review = () => {
    if (unsaved > 0) setBlocked(true) // Leaving would drop reps held only in memory.
    else location.hash = `/practice/${practiceId}/review`
  }
  const tap = (playerId: string, grade: Grade, at: number) => {
    const key = `${playerId} ${grade}`
    const bounced = lastTap.current.key === key && at - lastTap.current.at < BOUNCE_MS
    lastTap.current = { key, at }
    if (bounced) return
    setUndone(null)
    void recorder.record(playerId, grade)
  }
  const undo = () => {
    lastTap.current.key = '' // Undoing and tapping the same grade again is deliberate.
    setUndone(lastEntry?.id ?? null)
    void recorder.undo()
  }
  // Restoring it in the log clears the message too.
  const removed = reps.find((r) => r.id === undone && r.voidedAt !== null)
  const say = (r: Reception) => `${labels.get(r.playerId)} / ${SERVE_LABEL[r.serveType]} / ${r.grade}`
  const labels = new Map(lineup.map((e) => [e.playerId, e.label]))
  const total = scoreReps(reps).reps

  return (
    <>
    <div className={`live ${serveType}`}>
      <header className="live-head">
        <h1>{drill.name}<span>{repCount(total)}</span></h1>
        <ServeSwitch value={serveType} onChange={(v) => void recorder.setServeType(v)} />
        <button onClick={() => setLogOpen(!logOpen)} aria-expanded={logOpen}>{logOpen ? 'Close log' : 'Fix a rep'}</button>
        <button onClick={review}>Review</button>
      </header>
      <div className="live-body">
        <main className="grid">
          {lineup.filter((e) => e.active).map(({ playerId, label, jersey }) => {
            const m = scoreReps(reps, { playerId, serveType })
            return (
              <div className="passer" key={playerId} role="group" aria-label={label}>
                <Jersey number={jersey} label={label} />
                <div className="passer-name">
                  <strong>{label}</strong>
                  <b className={`surname${(label.split(' ').at(-1) ?? '').length > 12 ? ' tiny' : ''}`} aria-hidden="true">{label.split(' ').at(-1)}</b>
                  <span>{m.meanGrade === null ? 'No reps' : `${m.meanGrade.toFixed(2)} avg, ${repCount(m.reps)}`}</span>
                </div>
                {GRADES.map((grade) => {
                  const count = m[`n${grade}`]
                  const latest =
                    lastEntry?.playerId === playerId && lastEntry.grade === grade && lastEntry.serveType === serveType
                  return (
                    <button
                      key={grade}
                      className={`grade${latest ? ' latest' : ''}`}
                      aria-label={`${label} grade ${grade}`}
                      onClick={(e) => tap(playerId, grade, e.timeStamp)}
                    >
                      <b>{grade}</b>
                      <small aria-hidden="true">{count || ''}</small>
                      <i aria-hidden="true" style={{ width: m.reps ? `${(100 * count) / m.reps}%` : 0 }} />
                    </button>
                  )
                })}
              </div>
            )
          })}
          <button className="change" onClick={() => setPicking(true)}>Change passers</button>
        </main>
        {logOpen && <RepLog repository={repository} drill={{ ...drill, lineup: [...lineup] }} recorder={recorder} />}
      </div>
      <footer className={`strip${error ? ' failed' : removed ? ' undone' : ''}`}>
        <div aria-live="polite" className="last" data-testid="last-entry">
          {removed ? `Removed ${say(removed)}` : lastEntry ? say(lastEntry) : 'No reps yet'}
        </div>
        <div className="save-state" role="status" data-testid="save-state">
          {error
            ? `${unsaved} ${unsaved === 1 ? 'change' : 'changes'} NOT saved. Keep this screen open. ${error}`
            : unsaved > 0
              ? 'Saving…'
              : reps.length > 0
                ? 'Saved on this device'
                : ''}
          {blocked && ' Save before leaving.'}
        </div>
        {error && <button className="retry" onClick={() => void recorder.retry()}>Retry</button>}
        {removed && <button className="back" onClick={() => { setUndone(null); void recorder.restore(removed.id) }}>Put back</button>}
        <button className="undo" disabled={!lastEntry} onClick={undo}>Undo</button>
      </footer>
    </div>
    {picking && (
      <Sheet title="Change passers" onClose={() => setPicking(false)}>
        <p className="quiet">Tap to add or take out. Reps already recorded are kept.</p>
        <PasserPicker people={people} chosen={new Set(lineup.filter((e) => e.active).map((e) => e.playerId))} keepOne
          onToggle={(id) => void recorder.togglePasser(people.find((p) => p.id === id)!)} />
      </Sheet>
    )}
    </>
  )
}
