import { useState } from 'react'
import { repCount } from '../app/HomeScreen'
import { message } from '../app/hooks'
import { Jersey, PageHead } from '../app/ui'
import { saveFile } from '../exports/saveFile'
import { summaryCsv, summaryFilename } from '../exports/summaryCsv'
import {
  floatTopspinDifference, formatGrade, scoreReps, SERVE_LABEL, type PassingMetrics, type ServeType,
} from '../scoring/scoring'
import type { PracticeRepository, ReportSettings } from '../storage/types'
import { Filters } from './Filters'
import { GradeBar } from './GradeBar'
import { allReps, lowestFirst, lowestWithEvidence, standing, writeFilter } from './passing'
import { StandingTag } from './StandingTag'
import { TargetsForm } from './TargetsForm'
import { useReport } from './useReport'

function ServeCells({ m, serve, settings }: { m: PassingMetrics; serve: ServeType; settings: ReportSettings | null }) {
  if (m.meanGrade === null) return <td className="none" colSpan={3}>No reps</td>
  return (
    <>
      <td className="mean">{formatGrade(m.meanGrade)}</td>
      <td className="count">{m.reps}</td>
      <td className="bar-cell">
        <GradeBar m={m} />
        {settings && <StandingTag value={standing(m, settings.targets[serve], settings.minReps)} />}
      </td>
    </>
  )
}

export const signed = (value: number | null): string =>
  value === null ? '–' : `${value > 0 ? '+' : value < 0 ? '−' : ''}${Math.abs(value).toFixed(2)}`

export function ReportScreen({ repository, query }: { repository: PracticeRepository; query: string }) {
  const { filter, report, error, reload } = useReport(repository, query)
  const [note, setNote] = useState<{ text: string; bad?: boolean } | null>(null)
  const head = (
    <PageHead title="Passing report">
      <a href="#/">Practices</a>
      {report && report.rows.length > 0 && (
        <button
          onClick={async () => {
            try {
              const one = report.chosen.length === 1 ? report.chosen[0]!.practice : null
              const name = summaryFilename(one)
              const result = await saveFile(name, summaryCsv(report.chosen, filter.serveType))
              setNote(result === 'cancelled' ? { text: 'Export cancelled.', bad: true } : { text: `Exported ${name}` })
            } catch (e) {
              setNote({ text: `Export failed: ${message(e)}`, bad: true })
            }
          }}
        >
          Export summary
        </button>
      )}
    </PageHead>
  )
  if (error) return <>{head}<main className="page"><p className="alert" role="alert">{error}</p></main></>
  if (!report) return <>{head}<main className="page"><p>Adding up reps…</p></main></>

  const { settings, bundles, chosen, rows } = report
  // Topspin leads, because it answers the coach's first question.
  const serves: ServeType[] = filter.serveType ? [filter.serveType] : ['topspin', 'float']
  const lead = serves[0]!
  const reps = allReps(chosen)
  const lowest = lowestWithEvidence(rows, lead, settings)
  const drafts = bundles.filter((b) => b.practice.status === 'draft').length
  const team = { float: scoreReps(reps, { serveType: 'float' }), topspin: scoreReps(reps, { serveType: 'topspin' }) }
  const shown = serves.reduce((n, s) => n + team[s].reps, 0)

  return (
    <>
      {head}
      <main className="page wide">
        {note && <p className={note.bad ? 'alert' : 'note'} role={note.bad ? 'alert' : 'status'}>{note.text}</p>}
        <Filters path="/reports" filter={filter} bundles={bundles} />
        {drafts > 0 && (
          <p className="quiet">
            {drafts === 1 ? '1 unfinished practice is' : `${drafts} unfinished practices are`} not included. Finish it to add its reps.
          </p>
        )}
        {rows.length === 0 ? (
          <p>{chosen.length === 0 && bundles.length > drafts ? 'No finished practice matches these filters.' : 'Finish a practice and its reps appear here.'}</p>
        ) : (
          <section>
            <p className="answer" data-testid="answer">
              {lowest
                ? <>Lowest {SERVE_LABEL[lead].toLowerCase()} average: <strong>{lowest.label}</strong>, {formatGrade(lowest[lead].meanGrade)} over {repCount(lowest[lead].reps)}.</>
                : <>No passer has {settings.minReps} {SERVE_LABEL[lead].toLowerCase()} reps yet, so treat these averages as early signs.</>}
            </p>
            <p className="quiet" data-testid="scope">
              {repCount(shown)} from {chosen.length} {chosen.length === 1 ? 'practice' : 'practices'}, lowest {SERVE_LABEL[lead].toLowerCase()} average first. Select a passer for details.
            </p>
            <div className="table-scroll">
              <table className="passers-table">
                <thead>
                  <tr>
                    <th scope="col">Passer</th>
                    {serves.map((s) => [
                      <th scope="col" key={s}>{SERVE_LABEL[s]}</th>, <th scope="col" key={`${s}n`}>Reps</th>,
                      <th scope="col" key={`${s}g`} className="bar-cell">Grades, 0 to 3</th>,
                    ])}
                    {serves.length === 2 && <th scope="col">Float minus topspin</th>}
                  </tr>
                </thead>
                <tbody>
                  {lowestFirst(rows, lead).map((r) => (
                    <tr key={r.playerId}>
                      <th scope="row">
                        <a href={`#/reports/${r.playerId}${writeFilter(filter)}`}><Jersey number={r.jersey} label={r.label} />{r.label}</a>
                      </th>
                      {serves.map((s) => <ServeCells key={s} m={r[s]} serve={s} settings={settings} />)}
                      {serves.length === 2 && <td className="count">{signed(r.difference)}</td>}
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr data-testid="report-total">
                    <th scope="row">Team</th>
                    {serves.map((s) => <ServeCells key={s} m={team[s]} serve={s} settings={null} />)}
                    {serves.length === 2 && <td className="count">{signed(floatTopspinDifference(team.float, team.topspin))}</td>}
                  </tr>
                </tfoot>
              </table>
            </div>
          </section>
        )}
        <section>
          <h2>Targets</h2>
          <p>Set the averages you want and the report marks each passer. They stay on this device.</p>
          <TargetsForm repository={repository} settings={settings} onSaved={reload} />
        </section>
      </main>
    </>
  )
}
