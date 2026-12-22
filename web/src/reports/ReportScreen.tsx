import { useState } from 'react'
import { repCount } from '../app/HomeScreen'
import { message } from '../app/hooks'
import { Jersey, PageHead } from '../app/ui'
import { saveFile } from '../exports/saveFile'
import { reportCsv, summaryFilename } from '../exports/summaryCsv'
import {
  floatTopspinDifference, formatGrade, SERVE_LABEL, type PassingMetrics, type ServeType,
} from '../scoring/scoring'
import { useTeam } from '../cloud/session'
import type { PracticeRepository, ReportSettings } from '../storage/types'
import { Filters } from './Filters'
import { GradeBar } from './GradeBar'
import { lowestFirst, lowestWithEvidence, scoreSessions, standing, writeFilter } from './passing'
import { ReportTabs } from './StatsScreen'
import { StandingTag } from './StandingTag'
import { TargetsForm } from './TargetsForm'
import { useReport } from './useReport'

function ServeCells({ m, serve, settings }: { m: PassingMetrics; serve: ServeType; settings: ReportSettings | null }) {
  if (m.meanGrade === null) return <td className="none" colSpan={3} data-label={SERVE_LABEL[serve]}>No reps</td>
  return (
    <>
      <td className="mean" data-label={SERVE_LABEL[serve]}>{formatGrade(m.meanGrade)}</td>
      <td className="count" data-label="Reps">{m.reps}</td>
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
  const { canManage, member } = useTeam()
  const [note, setNote] = useState<{ text: string; bad?: boolean } | null>(null)
  const head = (
    <PageHead title="Passing report">
      <a href="#/">Practices</a>
      {canManage && <a href="#/import">Import Excel</a>}
      {report && report.rows.length > 0 && (
        <button
          onClick={async () => {
            try {
              const name = summaryFilename(null)
              const result = await saveFile(name, reportCsv(report.chosen, report.bundles, filter.serveType))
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

  const { settings, sessions, drafts, chosen, rows } = report
  // Topspin leads, because it answers the coach's first question.
  const serves: ServeType[] = filter.serveType ? [filter.serveType] : ['topspin', 'float']
  const lead = serves[0]!
  const lowest = lowestWithEvidence(rows, lead, settings)
  const team = { float: scoreSessions(chosen, { serveType: 'float' }), topspin: scoreSessions(chosen, { serveType: 'topspin' }) }
  const dated = chosen.filter((s) => s.localDate !== null).length
  const undated = chosen.length > dated
  // Choosing a date drops undated Excel reps, so say so rather than let the total shrink silently.
  const hidden = (filter.from || filter.to) && !filter.sessionId && sessions.some((s) => s.localDate === null)
  const shown = serves.reduce((n, s) => n + team[s].reps, 0)

  return (
    <>
      {head}
      <main className="page wide">
        <ReportTabs current="passing" />
        {note && <p className={note.bad ? 'alert' : 'note'} role={note.bad ? 'alert' : 'status'}>{note.text}</p>}
        <Filters path="/reports" filter={filter} sessions={sessions} />
        {drafts > 0 && (
          <p className="quiet">
            {drafts === 1 ? '1 unfinished practice is' : `${drafts} unfinished practices are`} not included. Finish it to add its reps.
          </p>
        )}
        {rows.length === 0 ? (
          <p>{sessions.length > 0 ? 'No finished practice matches these filters.' : 'Finish a practice and its reps appear here.'}</p>
        ) : (
          <section>
            <p className="answer" data-testid="answer">
              {lowest
                ? <>Lowest {SERVE_LABEL[lead].toLowerCase()} average: <strong>{lowest.label}</strong>, {formatGrade(lowest[lead].meanGrade)} over {repCount(lowest[lead].reps)}.</>
                : <>No passer has {settings.minReps} {SERVE_LABEL[lead].toLowerCase()} reps yet, so treat these averages as early signs.</>}
            </p>
            <p className="quiet" data-testid="scope">
              {repCount(shown)} from {[dated > 0 && `${dated} ${dated === 1 ? 'practice' : 'practices'}`, undated && 'undated Excel totals'].filter(Boolean).join(' and ')}, lowest {SERVE_LABEL[lead].toLowerCase()} average first. Select a passer for details.
            </p>
            {hidden && <p className="quiet">Excel reps without a date are left out while a date is chosen.</p>}
            <div className="table-scroll">
              <table className="passers-table cards passing-table">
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
                      {serves.length === 2 && <td className="count gap" data-label="Float minus topspin">{signed(r.difference)}</td>}
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr data-testid="report-total">
                    <th scope="row">Team</th>
                    {serves.map((s) => <ServeCells key={s} m={team[s]} serve={s} settings={null} />)}
                    {serves.length === 2 && <td className="count gap" data-label="Float minus topspin">{signed(floatTopspinDifference(team.float, team.topspin))}</td>}
                  </tr>
                </tfoot>
              </table>
            </div>
          </section>
        )}
        <section>
          <h2>Targets</h2>
          <p>Set the averages you want and the report marks each passer. {member ? 'The whole team sees the same targets.' : 'They stay on this device.'}</p>
          {canManage ? <TargetsForm repository={repository} settings={settings} onSaved={reload} /> : <p>An admin sets the targets.</p>}
        </section>
      </main>
    </>
  )
}
