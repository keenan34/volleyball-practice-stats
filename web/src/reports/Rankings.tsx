import { useRef, type CSSProperties } from 'react'
import { Icon } from '../app/Icon'
import { move } from '../app/motion'
import { Face } from '../app/ui'
import { count } from '../app/format'
import { ordinal, skillInfo, type Skill } from './board'
import { NEEDS, needsWork, QA, SHORT, type Column, type Sort } from './columns'
import type { Metric, PlayerView } from './reportModel'
import { StatusTag } from '../lineups/AvailabilitySheet'
import { about } from '../roster/details'

export type Display = 'rank' | 'reps' | 'scores' | 'heat'

export function sayMetric(m: Metric, of: number): string {
  const name = skillInfo(m.skill).label
  if (!m.entry) return `${name}, nothing recorded`
  const unit = skillInfo(m.skill).unit
  return `${name}, ${m.text}, ${count(m.entry.n, unit.slice(0, -1))}, ${m.entry.rank === null ? 'too few to rank' : `${ordinal(m.entry.rank)} of ${of}, ${m.entry.toneText.toLowerCase()}`}`
}

/** `of` adds how many are ranked, for a phone, where no heading can say it. */
export function Badge({ metric: m, display = 'rank', of }: { metric: Metric; display?: Display; of?: number }) {
  if (!m.entry || display === 'scores') return null
  if (display === 'reps') return <span className="badge limited">{m.entry.n}</span>
  return <span className={`badge ${m.entry.tone ?? 'limited'}`}>{m.entry.rank === null ? 'Few' : of ? `${m.entry.rank}/${of}` : ordinal(m.entry.rank)}</span>
}

/** What a skill's color is measured against. */
export const rule = (skill: Skill, hasTarget: boolean) => (skill === 'short-court' ? 'even' : hasTarget ? 'target' : 'team')

const Under = ({ player: p, needs }: { player: PlayerView; needs: boolean }) => (
  <small className={needs && needsWork(p).length ? 'needs' : undefined}>{needs ? needsWork(p).map((s) => SHORT[s]).join(', ') || 'Nothing marked' : about(p)}</small>
)

const heat = (m: Metric, display: Display, hasTarget: boolean) =>
  display === 'heat' && m.entry
    ? { className: ` heat ${m.entry.tone ?? 'limited'}`, style: { '--heat': `${hasTarget ? 100 : Math.round(25 + 75 * Math.abs(m.entry.offset))}%` } as CSSProperties }
    : { className: '', style: undefined }

interface Props {
  title: string
  players: readonly PlayerView[]
  columns: readonly Column[]
  sort: Sort
  onSort: (s: Sort) => void
  selected: string | null
  onSelect: (id: string) => void
  onDetail: (skill: Skill, id: string) => void
  display: Display
  /** How many ranked players each skill has, and whether the coach set a target. */
  pool: Record<Skill, { ranked: number; hasTarget: boolean }>
  /** Selecting opens a sheet here, and only highlights when a panel is already beside the table. */
  opensSheet: boolean
}

export const nextSort = (now: Sort, id: string): Sort => ({ id, first: now.id === id ? !now.first : true })

export function RankingTable({ title, players, columns, sort, onSort, selected, onSelect, onDetail, display, pool, opensSheet }: Props) {
  const head = (id: string, label: string, spoken = label) => {
    const on = sort.id === id
    // Player numbers climb when sorted normally. Results fall, best first.
    const up = id === 'player' ? sort.first : !sort.first
    return (
      <button onClick={() => move(() => onSort(nextSort(sort, id)))} aria-label={`Sort by ${spoken}`} title={`Sort by ${spoken}`}>
        {label}<Icon name={on ? (up ? 'up' : 'down') : 'sort'} size={14} />
      </button>
    )
  }
  const aria = (id: string) => (sort.id !== id ? undefined : (id === 'player' ? sort.first : !sort.first) ? 'ascending' as const : 'descending' as const)
  const hasTeam = columns.some((c) => c.team !== '')
  return (
    <table className="rankings">
      <caption className="sr">{title}. Ranks compare each player with everyone on the team who has enough reps.</caption>
      <thead>
        <tr>
          <th scope="col" aria-sort={aria('player')}>{head('player', 'Player')}</th>
          {columns.map((c) => (
            <th scope="col" key={c.id} aria-sort={aria(c.id)} className={c.extra ? 'extra' : ''}>
              {c.value ? head(c.id, c.head, c.spoken) : <span title={c.spoken}>{c.head}</span>}
              {c.skill && <small>{pool[c.skill].ranked} ranked · vs {rule(c.skill, pool[c.skill].hasTarget)}</small>}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {players.map((p) => (
          <tr key={p.id} className={p.id === selected ? 'selected' : ''} style={{ viewTransitionName: `row-${p.id}` } as CSSProperties}>
            <th scope="row">
              <button className="who" onClick={() => onSelect(p.id)} aria-pressed={opensSheet ? undefined : p.id === selected} aria-haspopup={opensSheet ? 'dialog' : undefined}>
                <Face photo={p.photo} number={p.jersey} label={p.name} />
                <span><b>{p.name} <StatusTag status={p.status} /></b><Under player={p} needs={sort.id === NEEDS} /></span>
              </button>
            </th>
            {columns.map((c) => {
              if (!c.skill) return <td key={c.id} className={c.extra ? 'extra' : ''}>{c.show(p)}</td>
              const m = p.metrics[c.skill]
              if (!m.entry) return <td key={c.id} className="missing"><span aria-hidden="true">–</span><span className="sr">Nothing recorded</span></td>
              const h = heat(m, display, pool[c.skill].hasTarget)
              return (
                <td key={c.id} className={`metric${h.className}`} style={h.style}>
                  <button className="score" onClick={() => onDetail(c.skill!, p.id)} aria-label={`${p.name}, ${sayMetric(m, pool[c.skill].ranked)}`} title={m.entry.toneText}>
                    <b>{m.text}</b><Badge metric={m} display={display} />
                  </button>
                </td>
              )
            })}
          </tr>
        ))}
      </tbody>
      {hasTeam && (
        <tfoot><tr data-testid="team-row"><th scope="row">Team</th>{columns.map((c) => <td key={c.id} className={`${c.extra ? 'extra' : ''}${c.skill ? ' metric' : ''}`}>{c.skill ? <b>{c.team}</b> : c.team}</td>)}</tr></tfoot>
      )}
    </table>
  )
}

/** The same results for a phone: everyone's name, then five numbers in one row. */
export function PhoneList({ players, columns, sort, selected, onSelect, onDetail, display, pool }: Props) {
  const main = columns.filter((c) => !c.extra)
  const extra = columns.filter((c) => c.extra)
  const list = useRef<HTMLUListElement>(null)
  return (
    <ul className="phone-list" ref={list}>
      {players.map((p) => (
        <li key={p.id} data-qa-player-group data-qa-fit className={p.id === selected ? 'selected' : ''} style={{ viewTransitionName: `row-${p.id}` } as CSSProperties}>
          <button className="who" onClick={() => onSelect(p.id)} aria-haspopup="dialog">
            <Face photo={p.photo} number={p.jersey} label={p.name} />
            <span><b>{p.name} <StatusTag status={p.status} /></b><Under player={p} needs={sort.id === NEEDS} /></span>
            <Icon name="right" size={16} />
          </button>
          <div className="lanes">
            {main.map((c) => {
              const inside = <><span>{c.short}</span><b>{c.show(p)}</b></>
              if (!c.skill) return <div key={c.id} className="lane-cell">{inside}</div>
              const m = p.metrics[c.skill]
              const h = heat(m, display, pool[c.skill].hasTarget)
              return m.entry
                ? <button key={c.id} data-qa-skill={QA[c.skill]} className={`lane-cell${h.className}`} style={h.style} onClick={() => onDetail(c.skill!, p.id)} aria-label={`${p.name}, ${sayMetric(m, pool[c.skill].ranked)}`}>{inside}<Badge metric={m} display={display} of={pool[c.skill].ranked} /></button>
                : <div key={c.id} data-qa-skill={QA[c.skill]} className="lane-cell missing">{inside}</div>
            })}
          </div>
          {extra.length > 0 && (
            <details className="more">
              <summary>Breakdown<span className="sr"> for {p.name}</span></summary>
              <dl>{extra.map((c) => <div key={c.id}><dt>{c.short}</dt><dd>{c.show(p)}</dd></div>)}</dl>
            </details>
          )}
        </li>
      ))}
    </ul>
  )
}
