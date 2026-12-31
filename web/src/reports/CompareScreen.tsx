import { Icon } from '../app/Icon'
import { count } from '../app/format'
import { go } from '../app/hooks'
import { Face, Page } from '../app/ui'
import type { PracticeRepository } from '../storage/types'
import { compareTwo, ordinal, SKILLS, skillInfo, type Entry } from './board'
import { complete, Key, playerSeries, Radar } from './Profile'
import { buildReport, type PlayerView, type ReportModel } from './reportModel'
import { useReport } from './useReport'

/** Everyone with at least one result, which is who can be compared. */
export const comparable = (model: ReportModel): PlayerView[] => model.roster.filter((p) => SKILLS.some((s) => p.metrics[s.skill].entry))

/** Two players, skill by skill. Nobody leads a skill without enough reps on both sides. */
export function Comparison({ model, a: askedA, b: askedB, onChange }: {
  model: ReportModel; a: string | null; b: string | null; onChange: (a: string, b: string) => void
}) {
  const players = comparable(model)
  if (players.length < 2) return <p>Two players need stats in this range before you can compare them. Try all practices.</p>
  const a = players.find((p) => p.id === askedA) ?? players.find((p) => p.id !== askedB)!
  const b = players.find((p) => p.id === askedB && p.id !== a.id) ?? players.find((p) => p.id !== a.id)!
  const duels = compareTwo(SKILLS.map((s) => model.boards[s.skill]), a.id, b.id)
  const wins = (side: 'a' | 'b') => duels.filter((d) => d.winner === side).length
  const [x, y] = [wins('a'), wins('b')]
  const [one, two] = [playerSeries(a), playerSeries(b)]
  const pick = (name: 'a' | 'b', p: PlayerView, other: PlayerView, label: string) => (
    <div className={name}>
      <Face photo={p.photo} number={p.jersey} label={p.name} />
      <b>{p.name}</b>
      <select aria-label={label} value={p.id} onChange={(e) => (name === 'a' ? onChange(e.target.value, b.id) : onChange(a.id, e.target.value))}>
        {players.filter((o) => o.id !== other.id).map((o) => <option key={o.id} value={o.id}>{o.jersey && `#${o.jersey} `}{o.name}</option>)}
      </select>
    </div>
  )
  const side = (p: PlayerView, e: Entry | null, name: 'a' | 'b', d: (typeof duels)[number]) => (
    <div className={`duel-side ${name}${d.winner === name ? ' wins' : ''}`}>
      <b>{p.metrics[d.skill].text}{d.winner === name && <span className="sr">, leads</span>}</b>
      <small>{!e ? 'No stats' : `${count(e.n, skillInfo(d.skill).unit.slice(0, -1))}, ${e.rank === null ? 'too few' : ordinal(e.rank)}`}</small>
      <span className="duel-bar" aria-hidden="true">{e && <i style={{ width: `${8 + 92 * (d.best === d.worst ? 1 : (e.value - d.worst) / (d.best - d.worst))}%` }} />}</span>
    </div>
  )
  return (
    <div className="comparison">
      <div className="pair">
        {pick('a', a, b, 'First player')}
        <button className="square" aria-label="Swap players" title="Swap players" onClick={() => onChange(b.id, a.id)}><Icon name="swap" /></button>
        {pick('b', b, a, 'Second player')}
      </div>
      <p className="answer" data-testid="answer">
        {x + y === 0 ? 'They have no skill where both have enough reps to compare.'
          : x === y ? `Even: each leads in ${x}.`
            : <><strong>{x > y ? a.name : b.name}</strong> leads in {Math.max(x, y)} of {x + y}.</>}
      </p>
      <ul className="duels">
        {duels.map((d) => <li key={d.skill}>{side(a, d.a, 'a', d)}<h3>{skillInfo(d.skill).label}</h3>{side(b, d.b, 'b', d)}</li>)}
      </ul>
      {complete(one, two) && <><Radar main={one} other={two} /><Key main={a.name} other={b.name} /></>}
      <p className="quiet">A full bar matches the best on the team, and the shortest matches the lowest. Nobody leads until both have enough reps.{!model.hasTotals && ' Attack, serve and short court have nothing dated in this range, so they are left out.'}</p>
    </div>
  )
}

export function CompareScreen({ repository, query }: { repository: PracticeRepository; query: string }) {
  const { filter, report, error } = useReport(repository, query)
  const q = new URLSearchParams(query)
  const change = (a: string, b: string) => {
    const next = new URLSearchParams(query)
    next.set('a', a)
    next.set('b', b)
    go(`/reports?${next}`)
  }
  return (
    <Page title="Compare players" narrow actions={<a className="button" href="#/reports?view=players">All players</a>}>
      {error && <p className="alert" role="alert">{error}</p>}
      {!report ? !error && <p>Adding up stats…</p> : <section className="panel card"><Comparison model={buildReport(report, filter)} a={q.get('a')} b={q.get('b')} onChange={change} /></section>}
    </Page>
  )
}
