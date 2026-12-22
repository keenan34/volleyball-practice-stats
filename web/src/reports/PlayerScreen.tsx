import { formatDate, repCount } from '../app/HomeScreen'
import { PageHead } from '../app/ui'
import {
  formatGrade, formatRate, GRADES, scoreReps, SERVE_LABEL, SERVE_TYPES, type PassingMetrics,
} from '../scoring/scoring'
import type { PracticeRepository } from '../storage/types'
import { Filters } from './Filters'
import { GradeBar } from './GradeBar'
import { allReps, standing, writeFilter } from './passing'
import { StandingTag } from './StandingTag'
import { useReport } from './useReport'

function compare(player: PassingMetrics, group: PassingMetrics): string {
  if (player.meanGrade === null || group.meanGrade === null) return ''
  const gap = player.meanGrade - group.meanGrade
  const size = Math.abs(gap).toFixed(2)
  return size === '0.00' ? 'Same as all passers combined.' : `${size} ${gap > 0 ? 'above' : 'below'} all passers combined.`
}

export function PlayerScreen({
  repository, playerId, query,
}: { repository: PracticeRepository; playerId: string; query: string }) {
  const { filter, report, error } = useReport(repository, query)
  const back = <a href={`#/reports${writeFilter(filter)}`}>All passers</a>
  if (error) return <><PageHead title="Passer">{back}</PageHead><main className="page"><p className="alert" role="alert">{error}</p></main></>
  if (!report) return <><PageHead title="Passer">{back}</PageHead><main className="page"><p>Adding up reps…</p></main></>

  const { settings, players, bundles, chosen, rows } = report
  const row = rows.find((r) => r.playerId === playerId)
  const player = players.find((p) => p.id === playerId)
  const label = row?.label ?? player?.displayName ?? 'Unknown passer'
  const serves = SERVE_TYPES.filter((s) => !filter.serveType || s === filter.serveType)
  const reps = allReps(chosen)
  const sessions = chosen.filter((b) => b.drills.some((d) => d.lineup.some((e) => e.playerId === playerId))).reverse()

  return (
    <>
      <PageHead title={label} sub={row?.jersey && `Number ${row.jersey}`}>{back}</PageHead>
      <main className="page wide">
        <Filters path={`/reports/${playerId}`} filter={filter} bundles={bundles} />
        {!row ? (
          <p>{label} was not in a finished practice that matches these filters.</p>
        ) : (
          <>
            <div className="profile">
              {serves.map((s) => {
                const m = row[s]
                const group = scoreReps(reps, { serveType: s })
                return (
                  <section key={s} aria-label={SERVE_LABEL[s]}>
                    <h2>{SERVE_LABEL[s]}</h2>
                    {m.meanGrade === null ? <p>No {SERVE_LABEL[s].toLowerCase()} reps.</p> : (
                      <>
                        <p className="big-mean">{formatGrade(m.meanGrade)}</p>
                        <p>
                          {repCount(m.reps)}, {group.reps ? Math.round((100 * m.reps) / group.reps) : 0}% of the group’s.{' '}
                          <StandingTag value={standing(m, settings.targets[s], settings.minReps)} />
                        </p>
                        <GradeBar m={m} />
                        <dl>
                          {GRADES.map((g) => (
                            <div key={g}><dt className={`key k${g}`}>Grade {g}</dt><dd>{m[`n${g}`]}</dd><dd>{formatRate(m[`n${g}`] / m.reps)}</dd></div>
                          ))}
                        </dl>
                        <p>{compare(m, group)}</p>
                        <p className="quiet">All passers combined, including {label}: {formatGrade(group.meanGrade)} over {repCount(group.reps)}.</p>
                      </>
                    )}
                  </section>
                )
              })}
            </div>
            <section>
              <h2>By practice</h2>
              <div className="table-scroll">
                <table className="sessions">
                  <thead>
                    <tr>
                      <th scope="col">Practice</th>
                      {serves.map((s) => [<th scope="col" key={s}>{SERVE_LABEL[s]}</th>, <th scope="col" key={`${s}n`}>Reps</th>])}
                    </tr>
                  </thead>
                  <tbody>
                    {sessions.map(({ practice, receptions }) => (
                      <tr key={practice.id}>
                        <th scope="row"><a href={`#/practice/${practice.id}/review`}>{formatDate(practice.localDate)}</a></th>
                        {serves.map((s) => {
                          const m = scoreReps(receptions, { playerId, serveType: s })
                          return m.meanGrade === null
                            ? <td key={s} className="none" colSpan={2}>No reps</td>
                            : [<td key={s} className="mean">{formatGrade(m.meanGrade)}</td>, <td key={`${s}n`} className="count">{m.reps}</td>]
                        })}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          </>
        )}
        <p className="quiet">Removed reps and unfinished practices are not counted.</p>
      </main>
    </>
  )
}
