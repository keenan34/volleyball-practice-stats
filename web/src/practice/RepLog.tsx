import { useCallback, useState, useSyncExternalStore } from 'react'
import { useLoad } from '../app/hooks'
import { Jersey, jerseyText } from '../app/ui'
import { GRADES, SERVE_LABEL } from '../scoring/scoring'
import type { Change, Correction, Drill, PracticeRepository, Reception } from '../storage/types'
import type { DrillRecorder } from './recorder'
import { ServeSwitch } from './ServeSwitch'

const clock = (at: string) =>
  new Date(at).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', second: '2-digit' })

function describe(change: Change, name: (id: string) => string): string {
  const { action, before, after } = change
  if (action === 'create' || !before) return `Recorded ${name(after.playerId)}, ${SERVE_LABEL[after.serveType]}, ${after.grade}`
  if (action === 'void') return 'Removed'
  if (action === 'restore') return 'Restored'
  return [
    before.playerId !== after.playerId && `${name(before.playerId)} changed to ${name(after.playerId)}`,
    before.serveType !== after.serveType && `${SERVE_LABEL[before.serveType]} changed to ${SERVE_LABEL[after.serveType]}`,
    before.grade !== after.grade && `${before.grade} changed to ${after.grade}`,
  ].filter(Boolean).join(', ')
}

function RepEditor({
  repository, drill, recorder, rep, saved, onDone,
}: {
  repository: PracticeRepository; drill: Drill; recorder: DrillRecorder; rep: Reception; saved: boolean; onDone: () => void
}) {
  const [patch, setPatch] = useState<Correction>({})
  const name = (id: string) => drill.lineup.find((e) => e.playerId === id)?.label ?? 'Unknown player'
  // Reloads whenever a change to this rep reaches storage.
  const load = useCallback(
    () => (saved ? repository.history(rep.id) : Promise.resolve(null)),
    [repository, rep.id, rep.revision, saved],
  )
  const { data: history } = useLoad(load)
  const draft = { ...rep, ...patch }
  const changed = draft.playerId !== rep.playerId || draft.serveType !== rep.serveType || draft.grade !== rep.grade
  const removed = rep.voidedAt !== null

  return (
    <div className="editor">
      {removed ? (
        <button className="primary" onClick={() => void recorder.restore(rep.id)}>Restore this rep</button>
      ) : (
        <>
          <div className="choices" role="group" aria-label="Correct grade">
            {GRADES.map((g) => (
              <button key={g} aria-pressed={draft.grade === g} onClick={() => setPatch({ ...patch, grade: g })}>{g}</button>
            ))}
          </div>
          <ServeSwitch label="Correct serve type" value={draft.serveType} onChange={(serveType) => setPatch({ ...patch, serveType })} />
          <div className="choices passers" role="group" aria-label="Correct passer">
            {drill.lineup.map((e) => (
              <button
                key={e.playerId}
                aria-label={e.label}
                aria-pressed={draft.playerId === e.playerId}
                onClick={() => setPatch({ ...patch, playerId: e.playerId })}
              >
                {jerseyText(e.jersey, e.label)}
              </button>
            ))}
          </div>
          <div className="actions">
            <button onClick={() => void recorder.remove(rep.id)}>Remove rep</button>
            <button
              className="primary"
              disabled={!changed}
              onClick={() => {
                void recorder.correct([rep.id], patch)
                onDone()
              }}
            >
              Save change
            </button>
          </div>
        </>
      )}
      {history && history.length > 0 && (
        <ol className="history" aria-label="History">
          {history.map((c) => <li key={c.id}><time>{clock(c.changedAt)}</time> {describe(c, name)}</li>)}
        </ol>
      )}
    </div>
  )
}

export function RepLog({
  repository, drill, recorder,
}: { repository: PracticeRepository; drill: Drill; recorder: DrillRecorder }) {
  const { reps, unsaved } = useSyncExternalStore(recorder.subscribe, recorder.getState)
  const [openId, setOpenId] = useState<string | null>(null)
  const [count, setCount] = useState(1)
  const lineup = new Map(drill.lineup.map((e) => [e.playerId, e]))
  const newest = [...reps].sort((a, b) => b.sequence - a.sequence)
  const active = newest.filter((r) => r.voidedAt === null)
  const last = active[0]
  const n = Math.min(count, active.length)
  const other = last?.serveType === 'float' ? 'topspin' : 'float'

  return (
    <aside className="log" aria-label="Rep log">
      <h2>Rep log</h2>
      {last && (
        <div className="bulk" role="group" aria-label="Fix the serve type of recent reps">
          <p>Forgot to switch serve type?</p>
          <button aria-label="Fewer reps" disabled={n <= 1} onClick={() => setCount(n - 1)}>−</button>
          <button aria-label="More reps" disabled={n >= active.length} onClick={() => setCount(n + 1)}>+</button>
          <button
            className="primary"
            onClick={() => {
              void recorder.changeServeOfLast(n, other)
              setCount(1)
            }}
          >
            Change last {n === 1 ? 'rep' : `${n} reps`} to {SERVE_LABEL[other]}
          </button>
        </div>
      )}
      {newest.length === 0 && <p className="log-empty">Reps appear here as you record them. Tap one to fix it.</p>}
      <ol className="reps">
        {newest.map((rep) => {
          const player = lineup.get(rep.playerId)
          const open = openId === rep.id
          const position = active.indexOf(rep)
          return (
            <li key={rep.id} className={rep.voidedAt ? 'removed' : position >= 0 && position < n && count > 1 ? 'marked' : ''}>
              <button className="rep" aria-expanded={open} onClick={() => setOpenId(open ? null : rep.id)}>
                <Jersey number={player?.jersey ?? ''} label={player?.label ?? '?'} />
                <span className="rep-name">
                  <strong>{player?.label}</strong>
                  <span>
                    {SERVE_LABEL[rep.serveType]}
                    {rep.voidedAt ? ', removed' : rep.revision > 1 ? ', edited' : ''}
                  </span>
                </span>
                <time>{clock(rep.capturedAt)}</time>
                <b>{rep.grade}</b>
              </button>
              {open && (
                <RepEditor
                  key={rep.revision}
                  repository={repository}
                  drill={drill}
                  recorder={recorder}
                  rep={rep}
                  saved={unsaved === 0}
                  onDone={() => setOpenId(null)}
                />
              )}
            </li>
          )
        })}
      </ol>
    </aside>
  )
}
