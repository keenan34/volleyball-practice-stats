import { useCallback, useRef, useState } from 'react'
import { formatDate } from '../app/HomeScreen'
import { message, useLoad } from '../app/hooks'
import { repCsv, repCsvFilename } from '../exports/repCsv'
import { saveFile } from '../exports/saveFile'
import {
  floatTopspinDifference, formatGrade, formatRate, scoreReps, SERVE_LABEL, SERVE_TYPES,
  type PassingMetrics,
} from '../scoring/scoring'
import type { PracticeRepository } from '../storage/types'

function Cells({ m }: { m: PassingMetrics }) {
  return (
    <>
      <td>{m.n0}</td><td>{m.n1}</td><td>{m.n2}</td><td>{m.n3}</td>
      <td><strong>{m.reps}</strong></td>
      <td>{formatGrade(m.meanGrade)}</td>
      <td>{formatRate(m.zeroRate)}</td>
      <td>{formatRate(m.grade2PlusRate)}</td>
    </>
  )
}

export function ReviewScreen({ repository, practiceId }: { repository: PracticeRepository; practiceId: string }) {
  const { data, error, reload } = useLoad(
    useCallback(() => repository.getPractice(practiceId), [repository, practiceId]),
  )
  const [note, setNote] = useState<{ text: string; bad?: boolean } | null>(null)
  const dialog = useRef<HTMLDialogElement>(null)

  if (error || data === null) {
    return (
      <main className="page">
        <p className="alert" role="alert">{error ?? 'That practice was not found on this device.'}</p>
        <a className="button" href="#/">Back to practices</a>
      </main>
    )
  }
  if (!data) return <main className="page"><p>Opening report…</p></main>

  const { practice, drills, receptions } = data
  const draft = practice.status === 'draft'
  const exportReps = async () => {
    try {
      const name = repCsvFilename(data)
      const result = await saveFile(name, repCsv(data))
      setNote(result === 'cancelled' ? { text: 'Export cancelled.', bad: true } : { text: `Exported ${name}` })
    } catch (e) {
      setNote({ text: `Export failed: ${message(e)}`, bad: true })
    }
  }
  const finish = async () => {
    dialog.current?.close()
    try {
      await repository.finishPractice(practiceId)
      setNote({ text: 'Practice finished. Export a copy before you leave the gym.' })
      reload()
    } catch (e) {
      setNote({ text: `Could not finish: ${message(e)}`, bad: true })
    }
  }

  return (
    <main className="page wide">
      <header className="page-head">
        <h1>
          {draft ? 'Practice so far' : 'Practice report'}
          <span className="muted">{formatDate(practice.localDate)}</span>
        </h1>
        <nav>
          <a className="button" href="#/">Practices</a>
          {draft && <a className="button" href={`#/practice/${practiceId}`}>Keep recording</a>}
          <button className={draft ? '' : 'primary'} onClick={exportReps}>Export CSV</button>
          {draft && <button className="primary" onClick={() => dialog.current?.showModal()}>Finish practice</button>}
        </nav>
      </header>
      {note && <p className={note.bad ? 'alert' : 'notice'} role={note.bad ? 'alert' : 'status'}>{note.text}</p>}
      {drills.map((drill) => {
        const reps = receptions.filter((r) => r.drillId === drill.id)
        const byServe = SERVE_TYPES.map((serveType) => ({ serveType, m: scoreReps(reps, { serveType }) }))
        const difference = floatTopspinDifference(byServe[0]!.m, byServe[1]!.m)
        return (
          <section key={drill.id} className="card">
            <h2>{drill.name}</h2>
            <div className="table-scroll">
              <table>
                <thead>
                  <tr>
                    <th scope="col">Passer</th><th scope="col">Serve</th>
                    <th scope="col">0</th><th scope="col">1</th><th scope="col">2</th><th scope="col">3</th>
                    <th scope="col">Reps</th><th scope="col">Average</th><th scope="col">Grade 0</th><th scope="col">Grade 2+</th>
                  </tr>
                </thead>
                <tbody>
                  {drill.lineup.flatMap((e) => SERVE_TYPES.map((serveType) => (
                    <tr key={e.playerId + serveType}>
                      <th scope="row">{e.label}</th><td>{SERVE_LABEL[serveType]}</td>
                      <Cells m={scoreReps(reps, { playerId: e.playerId, serveType })} />
                    </tr>
                  )))}
                </tbody>
                <tfoot>
                  {byServe.map(({ serveType, m }) => (
                    <tr key={serveType}><th scope="row">Team</th><td>{SERVE_LABEL[serveType]}</td><Cells m={m} /></tr>
                  ))}
                  <tr data-testid="team-total"><th scope="row">Team</th><td>All</td><Cells m={scoreReps(reps)} /></tr>
                </tfoot>
              </table>
            </div>
            <p>
              Float minus topspin average:{' '}
              <strong>{difference === null ? 'needs reps of both serve types' : difference.toFixed(2)}</strong>
            </p>
          </section>
        )
      })}
      <dialog ref={dialog} aria-labelledby="finish-title">
        <h2 id="finish-title">Finish this practice?</h2>
        <p>You will not be able to add or undo reps in this version of the app.</p>
        <div className="row-actions">
          <button onClick={() => dialog.current?.close()}>Keep it open</button>
          <button className="primary" onClick={finish}>Finish</button>
        </div>
      </dialog>
    </main>
  )
}
