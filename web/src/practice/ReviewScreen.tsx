import { useCallback, useState } from 'react'
import { useTeam } from '../cloud/session'
import { formatDate, repCount } from '../app/format'
import { go, message, useLoad, whileNotRecording } from '../app/hooks'
import { Confirm, Face, Missing, Note, Page, type Said } from '../app/ui'
import { repCsv, repCsvFilename } from '../exports/repCsv'
import { summaryCsv, summaryFilename } from '../exports/summaryCsv'
import { saveFile } from '../exports/saveFile'
import { GradeBar } from '../reports/GradeBar'
import { PracticeBoard } from './PracticeBoard'
import {
  floatTopspinDifference, formatGrade, formatRate, GRADES, scoreReps, SERVE_LABEL, SERVE_TYPES,
  type PassingMetrics,
} from '../scoring/scoring'
import type { Drill, PracticeRepository, Reception } from '../storage/types'

function Cells({ m }: { m: PassingMetrics }) {
  if (m.reps === 0) return <td className="none" colSpan={9}>No reps</td>
  return (
    <>
      <td className="mean" data-label="Average">{formatGrade(m.meanGrade)}</td>
      <td className="count" data-label="Reps">{m.reps}</td>
      <td className="bar-cell"><GradeBar m={m} /></td>
      {GRADES.map((g) => <td key={g} data-label={`Grade ${g}`}>{m[`n${g}`]}</td>)}
      <td className="extra-rate">{formatRate(m.zeroRate)}</td>
      <td className="extra-rate">{formatRate(m.grade2PlusRate)}</td>
    </>
  )
}

function DrillReport({ drill, reps, draft }: { drill: Drill; reps: Reception[]; draft: boolean }) {
  const byServe = SERVE_TYPES.map((serveType) => ({ serveType, m: scoreReps(reps, { serveType }) }))
  const difference = floatTopspinDifference(byServe[0]!.m, byServe[1]!.m)
  const played = drill.lineup.filter((e) => reps.some((r) => r.playerId === e.playerId && r.voidedAt === null))
  const idle = drill.lineup.filter((e) => e.active && !played.includes(e))
  const path = `#/practice/${drill.practiceId}/drill/${drill.id}`
  return (
    <section className="panel drill" aria-label={drill.name}>
      <header>
        <h2>{drill.name}</h2>
        {draft && (
          <nav>
            <a className="button" href={`${path}/log`}>Fix a rep</a>
            <a className="button" href={path}>Keep recording</a>
          </nav>
        )}
      </header>
      <div className="table-scroll">
        <table className="cards review-table">
          <thead>
            <tr>
              <th scope="col">Passer</th><th scope="col">Serve</th>
              <th scope="col">Average</th><th scope="col">Reps</th><th scope="col" className="bar-cell">Grades</th>
              {GRADES.map((g) => <th key={g} scope="col" className={`key k${g}`}>{g}</th>)}
              <th scope="col" className="extra-rate">Grade 0</th><th scope="col" className="extra-rate">Grade 2+</th>
            </tr>
          </thead>
          {played.map((e) => (
            <tbody key={e.playerId}>
              {SERVE_TYPES.map((serveType, i) => (
                <tr key={serveType}>
                  {i === 0 && (
                    <th scope="rowgroup" rowSpan={2}><span className="who"><Face number={e.jersey} label={e.label} />{e.label}</span></th>
                  )}
                  <td>{SERVE_LABEL[serveType]}</td>
                  <Cells m={scoreReps(reps, { playerId: e.playerId, serveType })} />
                </tr>
              ))}
            </tbody>
          ))}
          <tfoot>
            {byServe.map(({ serveType, m }, i) => (
              <tr key={serveType}>
                {i === 0 && <th scope="rowgroup" rowSpan={3}>Team</th>}
                <td>{SERVE_LABEL[serveType]}</td><Cells m={m} />
              </tr>
            ))}
            <tr data-testid="team-total"><td>All serves</td><Cells m={scoreReps(reps)} /></tr>
          </tfoot>
        </table>
      </div>
      {idle.length > 0 && <p className="quiet">No reps: {idle.map((e) => e.label).join(', ')}.</p>}
      <p>
        {difference === null
          ? 'Record both serve types to compare them.'
          : difference === 0
            ? 'Float and topspin averages are equal.'
            : `The team averages ${Math.abs(difference).toFixed(2)} ${difference > 0 ? 'lower' : 'higher'} on topspin than on float.`}
      </p>
    </section>
  )
}

export function ReviewScreen({ repository, practiceId }: { repository: PracticeRepository; practiceId: string }) {
  const { data, error, reload } = useLoad(
    useCallback(() => repository.getPractice(practiceId), [repository, practiceId]),
  )
  const { member, canManage } = useTeam()
  const [note, setNote] = useState<Said>(null)
  const [asking, setAsking] = useState<'finish' | 'discard' | 'delete' | null>(null)
  if (error || data === null) return <Missing error={error} />
  if (!data) return <Page title="Practice report" />

  const { practice, drills, receptions } = data
  const draft = practice.status === 'draft'
  const total = scoreReps(receptions).reps
  const change = async (failure: string, run: () => Promise<void>, done: () => void) => {
    setAsking(null)
    try {
      await whileNotRecording(practiceId, run)
      done()
    } catch (e) {
      setNote({ text: `${failure} ${message(e)}`, bad: true })
    }
  }
  const finish = () =>
    change('Could not finish.', () => repository.finishPractice(practiceId), () => {
      setNote({ text: 'Practice finished. Export or back up before you leave the gym.' })
      reload()
    })
  const reopen = () =>
    change('Could not reopen.', () => repository.reopenPractice(practiceId), () => {
      setNote({ text: 'Practice reopened. Earlier exports will not include new changes.' })
      reload()
    })
  const discard = () =>
    change('Could not discard.', () => repository.discardPractice(practiceId), () => go('/practices'))
  const remove = () =>
    change('Could not delete.', () => repository.deletePractice(practiceId), () => go('/practices'))
  const lost = `This permanently deletes ${repCount(total)} ${member ? 'for the whole team' : 'from this device'}. It cannot be undone.`
  const save = async (name: string, text: () => string) => {
    try {
      const result = await saveFile(name, text())
      setNote(result === 'cancelled' ? { text: 'Export cancelled.', bad: true } : { text: `Exported ${name}` })
    } catch (e) {
      setNote({ text: `Export failed: ${message(e)}`, bad: true })
    }
  }

  return (
    <Page title={draft ? 'Practice so far' : 'Practice report'} sub={formatDate(practice.localDate)} actions={(
      <>
        <button onClick={() => save(repCsvFilename(data), () => repCsv(data))}>Export reps</button>
        <button onClick={() => save(summaryFilename(practice), () => summaryCsv([data]))}>Export summary</button>
        {draft ? (
          <>
            <a className="button" href={`#/practice/${practiceId}/new-drill`}>Add a drill</a>
            <button className="primary" onClick={() => setAsking('finish')}>Finish practice</button>
          </>
        ) : (
          <button onClick={reopen}>Reopen practice</button>
        )}
      </>
    )}>
        <Note note={note} />
        {total > 0 && <PracticeBoard repository={repository} bundle={data} />}
        {drills.length > 1 && <p data-testid="practice-total">{repCount(total)} across {drills.length} drills</p>}
        {drills.map((drill) => (
          <DrillReport key={drill.id} drill={drill} draft={draft} reps={receptions.filter((r) => r.drillId === drill.id)} />
        ))}
        {draft && <div><button className="discard" onClick={() => setAsking('discard')}>Discard this practice</button></div>}
        {!draft && canManage && <div><button className="discard" onClick={() => setAsking('delete')}>Delete this practice</button></div>}
      {asking === 'finish' && (
        <Confirm title="Finish this practice?" action="Finish" onConfirm={finish} onCancel={() => setAsking(null)}>
          <p>It moves to your finished practices. You can reopen it later to fix a rep.</p>
        </Confirm>
      )}
      {asking === 'discard' && (
        <Confirm title="Discard this practice?" action="Discard" onConfirm={discard} onCancel={() => setAsking(null)}>
          <p>{lost}</p>
        </Confirm>
      )}
      {asking === 'delete' && (
        <Confirm title={`Delete the ${formatDate(practice.localDate)} practice?`} action="Delete" onConfirm={remove} onCancel={() => setAsking(null)}>
          <p>{lost} Player averages will no longer include it.</p>
        </Confirm>
      )}
    </Page>
  )
}
