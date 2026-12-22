import { useCallback, useEffect, useState, useSyncExternalStore } from 'react'
import { useExclusive, useLoad, useWakeLock } from '../app/hooks'
import { GRADES, scoreReps, SERVE_LABEL } from '../scoring/scoring'
import type { Drill, PracticeRepository } from '../storage/types'
import { DrillRecorder } from './recorder'
import { ServeSwitch } from './ServeSwitch'

interface Props {
  repository: PracticeRepository
  practiceId: string
}

export function LiveScreen(props: Props) {
  const held = useExclusive(`recording-${props.practiceId}`)
  if (!held) {
    return (
      <main className="page">
        <h1>This drill is open in another tab</h1>
        <p role="status">Close it there and recording will continue here.</p>
        <a className="button" href="#/">Back to practices</a>
      </main>
    )
  }
  // Loads only after the lock is held, so it always starts from the latest saved reps.
  return <LiveLoader {...props} />
}

function LiveLoader({ repository, practiceId }: Props) {
  const load = useCallback(async () => {
    const bundle = await repository.getPractice(practiceId)
    const drill = bundle?.drills[0]
    if (!bundle || !drill) throw new Error('That practice was not found on this device.')
    if (bundle.practice.status === 'finished') return null
    return { drill, recorder: new DrillRecorder(repository, drill, bundle.receptions) }
  }, [repository, practiceId])
  const { data, error } = useLoad(load)
  useEffect(() => {
    if (data === null) location.replace(`#/practice/${practiceId}/review`)
  }, [data, practiceId])
  if (error) {
    return (
      <main className="page">
        <p className="alert" role="alert">{error}</p>
        <a className="button" href="#/">Back to practices</a>
      </main>
    )
  }
  if (!data) return <main className="page"><p>Opening drill…</p></main>
  return <LiveGrid drill={data.drill} recorder={data.recorder} practiceId={practiceId} />
}

function LiveGrid({ drill, recorder, practiceId }: { drill: Drill; recorder: DrillRecorder; practiceId: string }) {
  const { reps, serveType, unsaved, error, lastEntry } = useSyncExternalStore(recorder.subscribe, recorder.getState)
  const [blocked, setBlocked] = useState(false)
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
  const team = scoreReps(reps)

  return (
    <main className={`live serve-${serveType}`}>
      <header className="live-head">
        <h1>{drill.name}<span className="muted">{team.reps} {team.reps === 1 ? 'rep' : 'reps'}</span></h1>
        <ServeSwitch value={serveType} onChange={(v) => void recorder.setServeType(v)} />
        <button onClick={review}>Review</button>
      </header>
      <p className="serve-banner" data-testid="serve-banner">Recording {SERVE_LABEL[serveType]} serves</p>
      <div className="grid">
        {drill.lineup.map(({ playerId, label }) => {
          const m = scoreReps(reps, { playerId, serveType })
          return (
            <div className="passer" key={playerId} role="group" aria-label={label}>
              <div className="passer-name">
                <strong>{label}</strong>
                <span className="muted">
                  {m.meanGrade === null ? 'No reps' : `${m.meanGrade.toFixed(2)} avg · ${m.reps}`}
                </span>
              </div>
              {GRADES.map((grade) => (
                <button
                  key={grade}
                  className="grade"
                  aria-label={`${label} grade ${grade}`}
                  onClick={() => void recorder.record(playerId, grade)}
                >
                  <b>{grade}</b>
                  <small aria-hidden="true">{m[`n${grade}`]}</small>
                </button>
              ))}
            </div>
          )
        })}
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
                ? '✓ Saved on this device'
                : ''}
          {blocked && ' Save before leaving.'}
        </div>
        {error && <button className="primary" onClick={() => void recorder.retry()}>Retry</button>}
        <button className="undo" disabled={!lastEntry} onClick={() => void recorder.undo()}>Undo</button>
      </footer>
    </main>
  )
}
