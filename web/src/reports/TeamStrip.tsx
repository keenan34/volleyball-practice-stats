import type { Skill } from './board'
import { teamReps, trend, type ReportModel } from './reportModel'

function Spark({ values }: { values: number[] }) {
  if (values.length < 3) return null
  const [lo, hi] = [Math.min(...values), Math.max(...values)]
  const at = values.map((v, i) => `${(2 + (i * 92) / (values.length - 1)).toFixed(1)} ${(hi === lo ? 16 : 28 - ((v - lo) / (hi - lo)) * 24).toFixed(1)}`)
  const [x, y] = at.at(-1)!.split(' ')
  return (
    <svg className="spark" viewBox="0 0 98 32" aria-hidden="true">
      <path d={`M${at.join('L')}V32H2Z`} className="fill" /><path d={`M${at.join('L')}`} className="line" /><circle cx={x} cy={y} r="2.6" />
    </svg>
  )
}

/** The team in one row. A trend line appears only where the reps have dates. */
export function TeamStrip({ model, onOpen }: { model: ReportModel; onOpen: (skill: Skill | 'reps') => void }) {
  const reps = teamReps(model.sessions)
  const items: { id: Skill | 'reps'; long: string; short: string; value: string; trend: number[] }[] = []
  if (reps > 0) items.push({ id: 'reps', long: 'Passing reps', short: 'Passing reps', value: reps.toLocaleString('en-US'), trend: model.sessions.filter((s) => s.localDate).map((s) => teamReps([s])).filter((n) => n > 0) })
  const add = (id: Skill, long: string, short: string) => {
    const b = model.boards[id]
    if (b.average !== null) items.push({ id, long, short, value: b.averageText, trend: id === 'topspin' || id === 'float' ? trend(model.sessions, id).map((t) => t.value) : [] })
  }
  add('topspin', 'Topspin average', 'Topspin')
  add('float', 'Float average', 'Float')
  add('attacking', 'Attack efficiency', 'Attack')
  add('serving', 'Serve efficiency', 'Serve')
  if (items.length < 2) return null
  return (
    <section className={`panel strip-panel${reps > 0 ? ' has-reps' : ''}`} aria-label="Team summary" data-qa-fit>
      {items.map((i) => (
        <button key={i.id} onClick={() => onOpen(i.id)} aria-label={`Team ${i.long.toLowerCase()}, ${i.value}. Show the counts.`}>
          <span className="long">{i.long}</span><span className="short">{i.short}</span><b>{i.value}</b><Spark values={i.trend} />
        </button>
      ))}
    </section>
  )
}
