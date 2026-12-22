import { useTeam } from '../cloud/session'
import { Face, PageHead } from '../app/ui'
import { formatGrade, SERVE_LABEL, SERVE_TYPES } from '../scoring/scoring'
import type { PracticeRepository } from '../storage/types'
import { passerRows, scoreSessions, standing } from './passing'
import { StandingTag } from './StandingTag'
import { efficiency, formatEfficiency, statRows, teamRow, type StatRow } from './stats'
import { ReportTabs } from './StatsScreen'
import { useReport } from './useReport'

const None = ({ label }: { label: string }) => <td className="none" data-label={label}>–</td>

/** The roster, with everyone's main numbers. */
export function PlayersScreen({ repository }: { repository: PracticeRepository }) {
  const { report, error } = useReport(repository, '')
  const { canManage } = useTeam()
  const body = () => {
    if (!report) return error ? null : <p>Adding up stats…</p>
    const { players, history, chosen, settings } = report
    const passing = new Map(passerRows(chosen).map((r) => [r.playerId, r]))
    const byPlayer = (rows: StatRow[]) => new Map(rows.map((r) => [r.playerId, r]))
    const attackRows = statRows(history, players, 'attacking')
    const serveRows = statRows(history, players, 'serving')
    const [attack, serve, court] = [byPlayer(attackRows), byPlayer(serveRows), byPlayer(statRows(history, players, 'short-court'))]
    // Someone who left the team still appears while their stats count.
    const shown = players
      .filter((p) => p.active || passing.has(p.id) || attack.has(p.id) || serve.has(p.id) || court.has(p.id))
      .sort((a, b) => Number(b.active) - Number(a.active) || (Number(a.jersey) || 999) - (Number(b.jersey) || 999) || a.displayName.localeCompare(b.displayName))
    if (shown.length === 0) return <p>No players yet. {canManage ? <a href="#/team">Add your roster on the Admin page</a> : 'An admin can add the roster.'}</p>
    return (
      <section>
        <p className="quiet">
          Passing averages are out of 3. Attacking and serving show efficiency. Select a player for details.
          {canManage && <> <a href="#/team">Edit the roster</a></>}
        </p>
        <div className="table-scroll">
          <table className="passers-table stats-table cards players-table">
            <thead>
              <tr>
                <th scope="col">Player</th>
                {SERVE_TYPES.map((s) => <th scope="col" key={s}>{SERVE_LABEL[s]} passing</th>)}
                <th scope="col">Attacking</th><th scope="col">Serving</th><th scope="col">Short court</th>
              </tr>
            </thead>
            <tbody>
              {shown.map((p) => {
                const [a, s, c] = [attack.get(p.id), serve.get(p.id), court.get(p.id)]
                return (
                  <tr key={p.id}>
                    <th scope="row">
                      <a href={`#/reports/${p.id}`}><Face photo={p.photo} number={p.jersey} label={p.displayName} /><span>{p.displayName}{!p.active && ' (inactive)'}{p.photo && p.jersey && <small>Number {p.jersey}</small>}</span></a>
                    </th>
                    {SERVE_TYPES.map((t) => {
                      const m = passing.get(p.id)?.[t]
                      return !m || m.meanGrade === null ? <None key={t} label={SERVE_LABEL[t]} /> : (
                        <td key={t} className="count" data-label={SERVE_LABEL[t]}>
                          {formatGrade(m.meanGrade)}<StandingTag value={standing(m, settings.targets[t], settings.minReps)} />
                        </td>
                      )
                    })}
                    {a ? <td className="count" data-label="Attacking">{formatEfficiency(efficiency(a.all))}</td> : <None label="Attacking" />}
                    {s ? <td className="count" data-label="Serving">{formatEfficiency(efficiency(s.all))}</td> : <None label="Serving" />}
                    {c ? <td className="count" data-label="Short court">{c.all.good}–{c.all.bad}</td> : <None label="Short court" />}
                  </tr>
                )
              })}
            </tbody>
            <tfoot>
              <tr>
                <th scope="row">Team</th>
                {SERVE_TYPES.map((t) => <td key={t} className="count" data-label={SERVE_LABEL[t]}>{formatGrade(scoreSessions(chosen, { serveType: t }).meanGrade)}</td>)}
                <td className="count" data-label="Attacking">{formatEfficiency(efficiency(teamRow(attackRows).all))}</td>
                <td className="count" data-label="Serving">{formatEfficiency(efficiency(teamRow(serveRows).all))}</td>
                <td className="blank" />
              </tr>
            </tfoot>
          </table>
        </div>
      </section>
    )
  }
  return (
    <>
      <PageHead title="Players"><a href="#/">Practices</a></PageHead>
      <main className="page wide">
        <ReportTabs current="players" />
        {error && <p className="alert" role="alert">{error}</p>}
        {body()}
      </main>
    </>
  )
}
