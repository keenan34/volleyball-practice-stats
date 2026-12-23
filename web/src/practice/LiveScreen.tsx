import { useCallback, useEffect, useState, useSyncExternalStore } from 'react'
import { repCount } from '../app/format'
import { useLoad, useRecordingLock, useWakeLock } from '../app/hooks'
import { Jersey, Missing, Page } from '../app/ui'
import { GRADES, scoreReps, SERVE_LABEL } from '../scoring/scoring'
import type { Drill, PracticeRepository } from '../storage/types'
import { DrillRecorder } from './recorder'
import { RepLog } from './RepLog'
import { ServeSwitch } from './ServeSwitch'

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
    return { drill, recorder: new DrillRecorder(repository, drill, reps) }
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
  repository, drill, recorder, practiceId, startWithLog,
}: {
  repository: PracticeRepository
  drill: Drill
  recorder: DrillRecorder
  practiceId: string
  startWithLog: boolean
}) {
  const { reps, serveType, unsaved, error, lastEntry } = useSyncExternalStore(recorder.subscribe, recorder.getState)
  const [blocked, setBlocked] = useState(false)
  const [logOpen, setLogOpen] = useState(startWithLog)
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
  const labels = new Map(drill.lineup.map((e) => [e.playerId, e.label]))
  const total = scoreReps(reps).reps

  return (
    <div className={`live ${serveType}`}>
      <header className="live-head">
        <h1>{drill.name}<span>{repCount(total)}</span></h1>
        <ServeSwitch value={serveType} onChange={(v) => void recorder.setServeType(v)} />
        <button onClick={() => setLogOpen(!logOpen)} aria-expanded={logOpen}>{logOpen ? 'Close log' : 'Fix a rep'}</button>
        <button onClick={review}>Review</button>
      </header>
      <div className="live-body">
        <main className="grid">
          {drill.lineup.map(({ playerId, label, jersey }) => {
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
                      onClick={() => void recorder.record(playerId, grade)}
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
        </main>
        {logOpen && <RepLog repository={repository} drill={drill} recorder={recorder} />}
      </div>
      <footer className={`strip${error ? ' failed' : ''}`}>
        <div aria-live="polite" className="last" data-testid="last-entry">
          {lastEntry
            ? `${labels.get(lastEntry.playerId)} / ${SERVE_LABEL[lastEntry.serveType]} / ${lastEntry.grade}`
            : 'No reps yet'}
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
        <button className="undo" disabled={!lastEntry} onClick={() => void recorder.undo()}>Undo</button>
      </footer>
    </div>
  )
}
