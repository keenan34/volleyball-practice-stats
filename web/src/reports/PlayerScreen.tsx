import { repCount } from '../app/HomeScreen'
import { PageHead } from '../app/ui'
import {
  formatGrade, formatRate, GRADES, SERVE_LABEL, SERVE_TYPES, type PassingMetrics,
} from '../scoring/scoring'
import type { PracticeRepository } from '../storage/types'
import { Filters, sessionName } from './Filters'
import { GradeBar } from './GradeBar'
import { scoreSessions, standing, writeFilter } from './passing'
import { PlayerStats } from './StatsScreen'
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
  const back = <><a href="#/reports?view=players">All players</a><a href={`#/reports${writeFilter(filter)}`}>Passing report</a></>
  if (error) return <><PageHead title="Passer">{back}</PageHead><main className="page"><p className="alert" role="alert">{error}</p></main></>
  if (!report) return <><PageHead title="Passer">{back}</PageHead><main className="page"><p>Adding up reps…</p></main></>

  const { settings, players, sessions, chosen, rows } = report
  const row = rows.find((r) => r.playerId === playerId)
  const player = players.find((p) => p.id === playerId)
  const label = row?.label ?? player?.displayName ?? 'Unknown passer'
  const serves = SERVE_TYPES.filter((s) => !filter.serveType || s === filter.serveType)
  const own = chosen.filter((s) => s.passers.has(playerId)).reverse()

  return (
    <>
      <PageHead title={label} photo={player?.photo} sub={(row?.jersey || player?.jersey) && `Number ${row?.jersey || player?.jersey}`}>{back}</PageHead>
      <main className="page wide">
        <Filters path={`/reports/${playerId}`} filter={filter} sessions={sessions} />
        {!row ? (
          <p>{label} has no passing reps that match these filters.</p>
        ) : (
          <>
            <div className="profile">
              {serves.map((s) => {
                const m = row[s]
                const group = scoreSessions(chosen, { serveType: s })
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
                <table className="sessions cards">
                  <thead>
                    <tr>
                      <th scope="col">Practice</th>
                      {serves.map((s) => [<th scope="col" key={s}>{SERVE_LABEL[s]}</th>, <th scope="col" key={`${s}n`}>Reps</th>])}
                    </tr>
                  </thead>
                  <tbody>
                    {own.map((session) => (
                      <tr key={session.id}>
                        <th scope="row">
                          {session.source === 'app'
                            ? <a href={`#/practice/${session.id}/review`}>{sessionName(session)}</a>
                            : sessionName(session)}
                        </th>
                        {serves.map((s) => {
                          const m = scoreSessions([session], { playerId, serveType: s })
                          return m.meanGrade === null
                            ? <td key={s} className="none" colSpan={2} data-label={SERVE_LABEL[s]}>No reps</td>
                            : [<td key={s} className="mean" data-label={SERVE_LABEL[s]}>{formatGrade(m.meanGrade)}</td>, <td key={`${s}n`} className="count" data-label="Reps">{m.reps}</td>]
                        })}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          </>
        )}
        <PlayerStats repository={repository} playerId={playerId} />
        <p className="quiet">Removed reps and unfinished practices are not counted.</p>
      </main>
    </>
  )
}
