import type { PracticeRepository } from '../storage/types'
import { CONTEXTS, efficiency, formatEfficiency, formatPercent, goodRate, inRate, statRows, type StatView } from './stats'
import { useReport } from './useReport'

/** A player's other stats, for their own page. */
export function PlayerStats({ repository, playerId }: { repository: PracticeRepository; playerId: string }) {
  const { report } = useReport(repository, '')
  if (!report) return null
  const own = (view: StatView) => statRows(report.history, report.players, view).find((r) => r.playerId === playerId)
  const [attack, serve, court] = [own('attacking'), own('serving'), own('short-court')]
  if (!attack && !serve && !court) return null
  return (
    <section className="panel card">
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
