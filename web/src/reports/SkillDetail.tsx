import { Face, Sheet } from '../app/ui'
import { count, shortDate } from '../app/format'
import { formatGrade, formatRate, GRADES, metrics } from '../scoring/scoring'
import type { ReportSettings } from '../storage/types'
import { isPassing, ordinal, skillInfo, type Skill } from './board'
import { signed } from './columns'
import { GradeBar } from './GradeBar'
import { scoreSessions } from './passing'
import { Badge } from './Rankings'
import { ruleFor, teamReps, trend, type PlayerView, type ReportModel } from './reportModel'
import { badRate, CONTEXTS, efficiency, formatEfficiency, formatPercent, goodRate, inRate, teamRow, type Tally } from './stats'

const WORDS = { attacking: ['Kills', 'Errors', 'Attempts'], serving: ['Aces', 'Errors', 'Serves'], 'short-court': ['Wins', 'Losses', 'Games'] } as const
const Split = ({ items }: { items: [string, string | number][] }) => (
  <dl className="split">{items.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
)

function History({ rows, max, text }: { rows: { id: string; date: string; value: number; reps: number }[]; max: number; text: (v: number) => string }) {
  if (rows.length === 0) return <p className="quiet">None of these reps have a date.</p>
  return (
    <ul className="by-practice">
      {[...rows].reverse().map((r) => (
        <li key={r.id}><time dateTime={r.date}>{shortDate(r.date)}</time><span aria-hidden="true"><i style={{ width: `${(100 * r.value) / max}%` }} /></span><b>{text(r.value)}</b><small>{count(r.reps, 'rep')}</small></li>
      ))}
    </ul>
  )
}

/** The counts and practices behind one number, for a player or for the whole team. */
export function SkillDetail({ skill, player: p, model, settings, onClose, onProfile }: {
  skill: Skill | 'reps'; player: PlayerView | null; model: ReportModel; settings: ReportSettings; onClose: () => void; onProfile?: () => void
}) {
  if (skill === 'reps') {
    const rows = model.sessions.flatMap((s) => { const n = teamReps([s]); return s.localDate && n ? [{ id: s.id, date: s.localDate, value: n, reps: n }] : [] })
    const undated = teamReps(model.sessions.filter((s) => s.localDate === null))
    return (
      <Sheet title="Passing reps" onClose={onClose}>
        <div className="evidence"><div><h3>Whole team</h3><p className="quiet">Float and topspin together</p></div><strong>{teamReps(model.sessions).toLocaleString('en-US')}</strong></div>
        {undated > 0 && <p className="quiet">{undated.toLocaleString('en-US')} came from Excel without a date.</p>}
        <h3>By practice</h3>
        <History rows={rows} max={Math.max(1, ...rows.map((r) => r.value))} text={(v) => String(v)} />
      </Sheet>
    )
  }
  const board = model.boards[skill]
  const m = p?.metrics[skill]
  const target = isPassing(skill) ? settings.targets[skill] : undefined
  const { unit, label } = skillInfo(skill)
  const pass = isPassing(skill) ? (p?.passing?.[skill] ?? scoreSessions(model.sessions, { serveType: skill })) : metrics({ n0: 0, n1: 0, n2: 0, n3: 0 })
  const everyone = !isPassing(skill) ? teamRow(model.roster.flatMap((x) => x.stats[skill] ?? [])) : null
  const row = !isPassing(skill) ? (p ? p.stats[skill] : everyone) : null
  const n = isPassing(skill) ? pass.reps : row?.all.total ?? 0
  const value = p ? m!.text : board.averageText
  const gapFrom = isPassing(skill) && pass.meanGrade !== null && target ? pass.meanGrade - target.strong : null
  const tally = (t: Tally): [string, string | number][] => {
    const [good, bad, all] = WORDS[skill as keyof typeof WORDS]
    return [[good, t.good], [bad, t.bad], [all, t.total],
      ...(skill === 'short-court' ? [['Won', formatPercent(goodRate(t))]] : skill === 'serving' ? [['Serves in', formatPercent(inRate(t))], ['Ace rate', formatPercent(goodRate(t))]] : [['Kill rate', formatPercent(goodRate(t))], ['Error rate', formatPercent(badRate(t))]]) as [string, string][]]
  }
  return (
    <Sheet title={isPassing(skill) ? `${label} passing` : label} onClose={onClose}>
      <div className="evidence">
        {p && <Face photo={p.photo} number={p.jersey} label={p.name} />}
        <div>
          <h3>{p?.name ?? 'Whole team'}</h3>
          <p className="quiet">{count(n, unit.slice(0, -1))}{m?.entry?.rank != null && `, ${ordinal(m.entry.rank)} of ${board.ranked.length} ranked`}</p>
        </div>
        <strong>{value}</strong>
      </div>
      {m && <p className="verdict-line"><Badge metric={m} /> {m.entry?.toneText === 'Limited evidence' ? `Ranked from ${board.minReps} ${unit}. This player has ${n}.` : <><b>{m.entry?.toneText}.</b> {ruleFor(board, target)}</>}</p>}
      {isPassing(skill) ? (
        <>
          <GradeBar m={pass} />
          <Split items={GRADES.map((g) => [`Grade ${g}`, pass[`n${g}`]])} />
          <p className="quiet">
            Grade 2 or 3 on {formatRate(pass.grade2PlusRate)}. Grade 0 on {formatRate(pass.zeroRate)}.
            {gapFrom !== null && ` ${signed(gapFrom)} from the strong line of ${target!.strong}.`}
            {p && board.average !== null && pass.meanGrade !== null && ` ${signed(pass.meanGrade - board.average)} from the team’s ${formatGrade(board.average)}.`}
          </p>
          <h3>By practice</h3>
          <History rows={trend(model.sessions, skill, p?.id)} max={3} text={(v) => v.toFixed(2)} />
        </>
      ) : row && (
        <>
          <Split items={tally(row.all)} />
          {skill === 'attacking' && (
            <><h3>By situation</h3>
              <table className="breakdown"><thead><tr><th scope="col">Situation</th><th scope="col">Efficiency</th><th scope="col">Kills</th><th scope="col">Errors</th><th scope="col">Attempts</th></tr></thead>
                <tbody>{CONTEXTS.filter((c) => row.by[c.context].total > 0).map(({ context, label: name }) => { const t = row.by[context]; return <tr key={context}><th scope="row">{name}</th><td><b>{formatEfficiency(efficiency(t))}</b></td><td>{t.good}</td><td>{t.bad}</td><td>{t.total}</td></tr> })}</tbody></table></>
          )}
          <p className="quiet">From the Excel workbook.</p>
        </>
      )}
      {onProfile && <button onClick={onProfile}>Open {p?.name}’s profile</button>}
    </Sheet>
  )
}
