import { useState, type CSSProperties } from 'react'
import { useTeam } from '../cloud/session'
import { message } from '../app/hooks'
import { Face, PageHead } from '../app/ui'
import { saveFile } from '../exports/saveFile'
import { statsCsv, statsFilename } from '../exports/statsCsv'
import type { PracticeRepository } from '../storage/types'
import {
  CONTEXTS, efficiency, formatEfficiency, formatPercent, goodRate, headline, inRate, statRows, teamRow, VIEWS,
  type ReportView, type StatRow, type StatView, type Tally,
} from './stats'
import { buildBoard } from './board'
import { Court, GapBar } from './Court'
import { useReport } from './useReport'

export const ReportTabs = ({ current }: { current: ReportView }) => (
  <nav className="report-tabs" aria-label="Report">
    {VIEWS.map(({ view, label }) => (
      <a key={view} href={view === 'passing' ? '#/reports' : `#/reports?view=${view}`} aria-current={view === current ? 'page' : undefined}>{label}</a>
    ))}
  </nav>
)

const TEXT: Record<StatView, { title: string; best: string; unit: string; how: string }> = {
  attacking: { title: 'Attacking report', best: 'Highest hitting efficiency', unit: 'attempts', how: 'Efficiency is kills minus errors, divided by attempts.' },
  serving: { title: 'Serving report', best: 'Highest serving efficiency', unit: 'serves', how: 'Efficiency is aces minus errors, divided by serves.' },
  'short-court': { title: 'Short court report', best: 'Best record', unit: 'games', how: 'Partners are not in the totals, so this shows each player’s own record.' },
}

const HEADS: Record<StatView, string[]> = {
  attacking: ['Efficiency', 'Kills', 'Errors', 'Attempts', ...CONTEXTS.map((c) => c.label)],
  serving: ['Efficiency', 'Aces', 'Errors', 'Serves', 'Serves in', 'Ace rate'],
  'short-court': ['Win rate', 'Wins', 'Losses', 'Games'],
}

const Situation = ({ t, label }: { t: Tally; label: string }) =>
  t.total === 0 ? <td className="none" data-label={label}>None</td> : <td className="count" data-label={label}>{formatEfficiency(efficiency(t))}<small> of {t.total}</small></td>

function Cells({ view, row, minReps }: { view: StatView; row: Pick<StatRow, 'all' | 'by'>; minReps: number | null }) {
  const t = row.all
  const heads = HEADS[view]
  return (
    <>
      <td className="mean" data-label={heads[0]}>{view === 'short-court' ? formatPercent(goodRate(t)) : formatEfficiency(efficiency(t))}</td>
      <td className="count" data-label={heads[1]}>{t.good}</td>
      <td className="count" data-label={heads[2]}>{t.bad}</td>
      <td className="count" data-label={heads[3]}>{t.total}{minReps !== null && view !== 'short-court' && t.total < minReps && <small className="limited">Limited evidence</small>}</td>
      {view === 'attacking' && CONTEXTS.map(({ context, label }) => <Situation key={context} label={label} t={row.by[context]} />)}
      {view === 'serving' && <><td className="count" data-label={heads[4]}>{formatPercent(inRate(t))}</td><td className="count" data-label={heads[5]}>{formatPercent(goodRate(t))}</td></>}
    </>
  )
}

export function StatsScreen({ repository, view }: { repository: PracticeRepository; view: StatView }) {
  const { report, error } = useReport(repository, '')
  const { canManage } = useTeam()
  const [note, setNote] = useState<{ text: string; bad?: boolean } | null>(null)
  const rows = report ? statRows(report.history, report.players, view) : []
  const text = TEXT[view]
  const minReps = report?.settings.minReps ?? 0
  const board = report && buildBoard(view, report)
  const entries = new Map(board?.entries.map((e) => [e.playerId, e]))
  // The board puts anyone without enough reps last.
  const ordered = [...entries.keys()].flatMap((id) => rows.find((r) => r.playerId === id) ?? [])
  const best = rows.find((r) => r.playerId === board?.ranked[0]?.playerId)
  const save = async () => {
    try {
      const name = statsFilename(view)
      const result = await saveFile(name, statsCsv(view, rows))
      setNote(result === 'cancelled' ? { text: 'Export cancelled.', bad: true } : { text: `Exported ${name}` })
    } catch (e) {
      setNote({ text: `Export failed: ${message(e)}`, bad: true })
    }
  }
  return (
    <>
      <PageHead title={text.title}>
        <a href="#/">Practices</a>
        {canManage && <a href="#/import">Import Excel</a>}
        {rows.length > 0 && <button onClick={save}>Export summary</button>}
      </PageHead>
      <main className="page wide">
        <ReportTabs current={view} />
        {error && <p className="alert" role="alert">{error}</p>}
        {note && <p className={note.bad ? 'alert' : 'note'} role={note.bad ? 'alert' : 'status'}>{note.text}</p>}
        {!report && !error && <p>Adding up totals…</p>}
        {report && rows.length === 0 && <p>Nothing yet. These totals come from the Excel workbook. An admin can add them with Import Excel.</p>}
        {rows.length > 0 && (
          <section>
            {best && (
              <p className="answer" data-testid="answer">
                {text.best}: <strong>{best.label}</strong>,{' '}
                {view === 'short-court' ? `${best.all.good}–${best.all.bad}` : `${formatEfficiency(headline(view, best.all))} over ${best.all.total} ${text.unit}`}.
              </p>
            )}
            {board && <Court board={board} />}
            <p className="quiet">Totals from the Excel workbook, best first. They have no dates. {text.how}</p>
            <div className="table-scroll">
              <table className={`passers-table stats-table cards ${view}-table`}>
                <thead><tr><th scope="col">Player</th>{HEADS[view].map((h) => <th scope="col" key={h}>{h}</th>)}</tr></thead>
                <tbody>
                  {ordered.map((r) => (
                    <tr key={r.playerId} style={{ viewTransitionName: `row-${r.playerId}` } as CSSProperties}>
                      <th scope="row"><a href={`#/reports/${r.playerId}`}><span className="rank">{entries.get(r.playerId)?.rank ?? '–'}</span><Face photo={entries.get(r.playerId)?.photo} number={r.jersey} label={r.label} /><span>{r.label}<GapBar entry={entries.get(r.playerId)!} /></span></a></th>
                      <Cells view={view} row={r} minReps={minReps} />
                    </tr>
                  ))}
                </tbody>
                {/* Every game has winners and losers, so a team record would mean nothing. */}
                {view !== 'short-court' && (
                  <tfoot><tr data-testid="stats-total"><th scope="row">Team</th><Cells view={view} row={teamRow(rows)} minReps={null} /></tr></tfoot>
                )}
              </table>
            </div>
          </section>
        )}
      </main>
    </>
  )
}

/** A player's other stats, for their own page. */
export function PlayerStats({ repository, playerId }: { repository: PracticeRepository; playerId: string }) {
  const { report } = useReport(repository, '')
  if (!report) return null
  const own = (view: StatView) => statRows(report.history, report.players, view).find((r) => r.playerId === playerId)
  const [attack, serve, court] = [own('attacking'), own('serving'), own('short-court')]
  if (!attack && !serve && !court) return null
  return (
    <section>
      <h2>Other stats</h2>
      <p className="quiet">Totals from the Excel workbook. The filters above do not apply, because these have no dates.</p>
      <div className="profile">
        {attack && (
          <section aria-label="Attacking">
            <h3>Attacking</h3>
            <p className="big-mean">{formatEfficiency(efficiency(attack.all))}</p>
            <p>{attack.all.good} kills and {attack.all.bad} errors in {attack.all.total} attempts.</p>
            <dl>
              {CONTEXTS.filter((c) => attack.by[c.context].total > 0).map(({ context, label }) => (
                <div key={context}><dt>{label}</dt><dd>{attack.by[context].total}</dd><dd>{formatEfficiency(efficiency(attack.by[context]))}</dd></div>
              ))}
            </dl>
          </section>
        )}
        {serve && (
          <section aria-label="Serving">
            <h3>Serving</h3>
            <p className="big-mean">{formatEfficiency(efficiency(serve.all))}</p>
            <p>{serve.all.good} aces and {serve.all.bad} errors in {serve.all.total} serves. {formatPercent(inRate(serve.all))} in.</p>
          </section>
        )}
        {court && (
          <section aria-label="Short court">
            <h3>Short court</h3>
            <p className="big-mean">{court.all.good}–{court.all.bad}</p>
            <p>Won {formatPercent(goodRate(court.all))} of {court.all.total} games.</p>
          </section>
        )}
      </div>
    </section>
  )
}
