import type { CSSProperties } from 'react'
import { PageHead, Face } from '../app/ui'
import { go } from '../app/hooks'
import type { PracticeRepository } from '../storage/types'
import { buildBoard, compareTwo, ordinal, SKILLS, skillInfo, type Entry } from './board'
import { useReport } from './useReport'

/** Two players, skill by skill, with the net between them. */
export function CompareScreen({ repository, query }: { repository: PracticeRepository; query: string }) {
  const { report, error } = useReport(repository, '')
  const q = new URLSearchParams(query)
  const head = <PageHead title="Compare players"><a href="#/reports?view=players">All players</a></PageHead>
  if (!report) return <>{head}<main className="page">{error ? <p className="alert" role="alert">{error}</p> : <p>Adding up stats…</p>}</main></>
  const boards = SKILLS.map((s) => buildBoard(s.skill, report))
  const seen = new Set(boards.flatMap((b) => b.entries.map((e) => e.playerId)))
  const players = report.players.filter((p) => seen.has(p.id)).sort((x, y) => x.displayName.localeCompare(y.displayName))
  if (players.length < 2) return <>{head}<main className="page"><p>Two players need stats before you can compare them.</p></main></>
  const a = players.find((p) => p.id === q.get('a')) ?? players[0]!
  const b = players.find((p) => p.id === q.get('b') && p.id !== a.id) ?? players.find((p) => p.id !== a.id)!
  const duels = compareTwo(boards, a.id, b.id)
  const wins = (side: 'a' | 'b') => duels.filter((d) => d.winner === side).length
  const [x, y] = [wins('a'), wins('b')]
  const pick = (side: 'a' | 'b', id: string) => {
    const next = { a: a.id, b: b.id, [side]: id }
    // Choosing the player on the other side swaps them.
    if (next.a === next.b) next[side === 'a' ? 'b' : 'a'] = side === 'a' ? a.id : b.id
    go(`/reports?view=compare&a=${next.a}&b=${next.b}`)
  }
  const side = (name: 'a' | 'b', e: Entry | null, d: (typeof duels)[number], of: number) => (
    <div className={`duel-side ${name}${d.winner === name ? ' wins' : ''}`}>
      <b className="mean">{e?.text ?? '–'}</b>
      <small>{!e ? 'No stats' : e.rank === null ? `Only ${e.n} ${skillInfo(d.skill).unit}` : `${ordinal(e.rank)} of ${of}`}</small>
      <span className="duel-bar" aria-hidden="true">{e && <i style={{ width: `${8 + 92 * (d.best === d.worst ? 1 : (e.value - d.worst) / (d.best - d.worst))}%` }} />}</span>
    </div>
  )
  return (
    <>
      {head}
      <main className="page wide">
        <section className="duel">
          <div className="duel-heads">
            {([['a', a, 'First player'], ['b', b, 'Second player']] as const).map(([name, p, label]) => (
              <div key={name} className={name}>
                <span style={{ viewTransitionName: `player-${p.id}` } as CSSProperties}><Face photo={p.photo} number={p.jersey} label={p.displayName} /></span>
                <select aria-label={label} value={p.id} onChange={(e) => pick(name, e.target.value)}>
                  {players.map((o) => <option key={o.id} value={o.id}>{o.displayName}</option>)}
                </select>
              </div>
            ))}
          </div>
          <p className="answer" data-testid="answer">
            {x + y === 0 ? 'They have no skill where both have enough reps to compare.'
              : x === y ? `Even: each leads in ${x}.`
                : <><strong>{x > y ? a.displayName : b.displayName}</strong> leads in {Math.max(x, y)} of {x + y}.</>}
          </p>
          <ul className="duels">
            {duels.map((d) => {
              const of = boards.find((o) => o.skill === d.skill)!.ranked.length
              return <li key={d.skill}><h3>{skillInfo(d.skill).label}</h3>{side('a', d.a, d, of)}{side('b', d.b, d, of)}</li>
            })}
          </ul>
          <p className="quiet">A full bar matches the best on the team and the shortest matches the lowest. Red marks who leads. Nobody leads until both have enough reps.</p>
        </section>
      </main>
    </>
  )
}
