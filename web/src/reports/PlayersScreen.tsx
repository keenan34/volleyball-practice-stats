import { useState, type CSSProperties } from 'react'
import { useTeam } from '../cloud/session'
import { Face, PageHead } from '../app/ui'
import type { PracticeRepository } from '../storage/types'
import { buildBoard, ordinal, SKILLS, type Skill } from './board'
import { Segments } from './Court'
import { statRows } from './stats'
import { ReportTabs } from './StatsScreen'
import { useReport } from './useReport'

const None = ({ label }: { label: string }) => <td className="none" data-label={label}>–</td>

/** The roster, with everyone's main numbers. */
export function PlayersScreen({ repository }: { repository: PracticeRepository }) {
  const { report, error } = useReport(repository, '')
  const { canManage } = useTeam()
  const [order, setOrder] = useState<Skill | 'number'>('number')
  const body = () => {
    if (!report) return error ? null : <p>Adding up stats…</p>
    const { players, history } = report
    const boards = SKILLS.map((s) => ({ ...s, board: buildBoard(s.skill, report) }))
    const find = (skill: Skill, id: string) => boards.find((b) => b.skill === skill)!.board.entries.findIndex((e) => e.playerId === id)
    const records = new Map(statRows(history, players, 'short-court').map((r) => [r.playerId, `${r.all.good}–${r.all.bad}`]))
    const place = (id: string) => (order === 'number' || find(order, id) < 0 ? 999 : find(order, id))
    // Someone who left the team still appears while their stats count.
    const shown = players
      .filter((p) => p.active || boards.some((b) => find(b.skill, p.id) >= 0))
      .sort((a, b) => place(a.id) - place(b.id) || Number(b.active) - Number(a.active) || (Number(a.jersey) || 999) - (Number(b.jersey) || 999) || a.displayName.localeCompare(b.displayName))
    if (shown.length === 0) return <p>No players yet. {canManage ? <a href="#/team">Add your roster on the Admin page</a> : 'An admin can add the roster.'}</p>
    return (
      <section>
        <div className="board-tools">
          <Segments label="Sort by" value={order} onChange={setOrder} options={[{ value: 'number', label: 'Number' }, ...SKILLS.map((s) => ({ value: s.skill, label: s.label }))]} />
          <a className="button" href="#/reports?view=compare">Compare two players</a>
        </div>
        <p className="tone-key"><span className="tag strong">Strong</span><span className="tag middle">In between</span><span className="tag low">Needs work</span></p>
        <p className="quiet">
          {boards.some((b) => b.board.hasTarget) ? 'Passing uses the coach’s targets. The other skills compare' : 'Colors compare'} each player with the team average, and a stronger color means further from it. Tap a player for details.
          {canManage && <> <a href="#/team">Edit the roster</a></>}
        </p>
        <div className="table-scroll">
          <table className="passers-table stats-table cards players-table">
            <thead><tr><th scope="col">Player</th>{SKILLS.map((s) => <th scope="col" key={s.skill} aria-sort={order === s.skill ? 'descending' : undefined}>{s.label}</th>)}</tr></thead>
            <tbody>
              {shown.map((p) => (
                <tr key={p.id} style={{ viewTransitionName: `row-${p.id}` } as CSSProperties}>
                  <th scope="row">
                    <a href={`#/reports/${p.id}`}><Face photo={p.photo} number={p.jersey} label={p.displayName} /><span>{p.displayName}{!p.active && ' (inactive)'}{p.photo && p.jersey && <small>Number {p.jersey}</small>}</span></a>
                  </th>
                  {boards.map(({ skill, label, board }) => {
                    const e = board.entries[find(skill, p.id)]
                    return !e ? <None key={skill} label={label} /> : (
                      <td key={skill} className={`count heat ${e.tone ?? 'limited'}`} data-label={label} style={{ '--heat': `${board.hasTarget ? 100 : Math.round(25 + 75 * Math.abs(e.offset))}%` } as CSSProperties}>
                        {skill === 'short-court' ? records.get(p.id) : e.text}
                        <small>{e.rank === null ? 'Few reps' : ordinal(e.rank)}<span className="sr">, {e.toneText}</span></small>
                      </td>
                    )
                  })}
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr>
                <th scope="row">Team</th>
                {boards.map(({ skill, label, board }) => skill === 'short-court' ? <td key={skill} className="blank" /> : <td key={skill} className="count" data-label={label}>{board.averageText}</td>)}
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
