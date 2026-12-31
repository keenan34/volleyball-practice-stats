import { repCount } from '../app/format'
import { Page } from '../app/ui'
import {
  formatGrade, formatRate, GRADES, SERVE_LABEL, SERVE_TYPES, type PassingMetrics,
} from '../scoring/scoring'
import type { PracticeRepository } from '../storage/types'
import { buildBoard, ordinal, SKILLS } from './board'
import { sessionName, useRange } from './Filters'
import { GradeBar } from './GradeBar'
import { scoreSessions, standing, writeFilter } from './passing'
import { PlayerStats } from './PlayerStats'
import { filterHistoryStats } from './reportModel'
import { StandingTag } from './StandingTag'
import { useReport } from './useReport'
import { about } from '../roster/details'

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
  const range = useRange(`/reports/${playerId}`, filter, report?.sessions ?? [])
  if (error) return <Page title="Player"><p className="alert" role="alert">{error}</p></Page>
  if (!report) return <Page title="Player"><p>Adding up reps…</p></Page>

  const { settings, players, chosen, rows } = report
  const row = rows.find((r) => r.playerId === playerId)
  const player = players.find((p) => p.id === playerId)
  const label = row?.label ?? player?.displayName ?? 'Unknown passer'
  const serves = SERVE_TYPES.filter((s) => !filter.serveType || s === filter.serveType)
  const boards = SKILLS.map(({ skill, label: name }) => ({ skill, name, board: buildBoard(skill, { ...report, history: filterHistoryStats(report.history, chosen, filter) }) }))
    .flatMap((b) => { const me = b.board.entries.find((e) => e.playerId === playerId); return me ? [{ ...b, me }] : [] })
  const own = chosen.filter((s) => s.localDate !== null && s.passers.has(playerId))

  return (
    <Page title={label} narrow sub={player ? about(player) : row?.jersey && `#${row.jersey}`}
      actions={<><a className="button" href={`#/reports?${new URLSearchParams([['view', 'players'], ...new URLSearchParams(writeFilter({ ...filter, serveType: null }).slice(1))])}`}>All players</a><a className="button" href={`#/reports${writeFilter(filter)}`}>Passing report</a></>}>
      <div className="player-tools">
        {player?.photo && <img className="portrait" src={player.photo} alt="" />}
        {range.picker}{range.serve}
        <a className="button dark" href={`#/reports?view=compare&a=${playerId}`}>Compare with a teammate</a>
      </div>
      {range.context}
        {boards.length > 0 && (
          <section className="panel card" aria-label="Against the team">
            <h2>Against the team</h2>
            <p className="quiet">Each line is a teammate, worst to best. {label} is the marker. The tall line is the team average.</p>
            <ul className="places">
              {boards.map(({ skill, name, board, me }) => (
                <li key={skill} className={me.tone ?? 'limited'}>
                  <strong>{name}</strong>
                  <span className="place-line" aria-hidden="true">
                    {board.ranked.map((e) => <i key={e.playerId} style={{ left: `${50 + e.offset * 48}%` }} />)}
                    <i className="mid" /><i className="me" style={{ left: `${50 + me.offset * 48}%` }} />
                  </span>
                  <b className="mean">{me.text}</b>
                  <span>{me.rank === null ? `Only ${me.n} ${board.unit}` : `${ordinal(me.rank)} of ${board.ranked.length}`}</span>
                </li>
              ))}
            </ul>
          </section>
        )}
        {!row ? (
          <p>{label} has no passing reps that match these filters.</p>
        ) : (
          <>
            <div className="profile">
              {serves.map((s) => {
                const m = row[s]
                const group = scoreSessions(chosen, { serveType: s })
                return (
                  <section className="panel card" key={s} aria-label={SERVE_LABEL[s]}>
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
            {own.length > 0 && (
              <section className="panel card">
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
            )}
          </>
        )}
        <PlayerStats repository={repository} playerId={playerId} query={query} />
        <p className="quiet">Removed reps and unfinished practices are not counted.</p>
    </Page>
  )
}
