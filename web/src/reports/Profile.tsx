import { useState } from 'react'
import { count } from '../app/format'
import { Icon } from '../app/Icon'
import { jerseyText } from '../app/ui'
import { ordinal, SKILLS, type Skill } from './board'
import { SHORT } from './columns'
import { MIN_POOL, type PlayerView, type ReportModel } from './reportModel'

const CENTER = [170, 134] as const
const REACH = 94
const point = (i: number, v: number): string => {
  const angle = (i * 2 * Math.PI) / SKILLS.length
  return `${(CENTER[0] + Math.sin(angle) * v * REACH / 100).toFixed(1)} ${(CENTER[1] - Math.cos(angle) * v * REACH / 100).toFixed(1)}`
}
const shape = (values: readonly number[]): string => `M${values.map((v, i) => point(i, v)).join('L')}Z`
const LABEL_AT = [[170, 20], [294, 92], [246, 238], [94, 238], [44, 92]] as const

export interface Series { name: string; values: readonly (number | null)[] }

/** Five skills on one 0 to 100 scale among teammates. Only drawn when every point is real. */
export function Radar({ main, other }: { main: Series; other: Series }) {
  const [a, b] = [main.values as number[], other.values as number[]]
  return (
    <svg className="radar" viewBox="0 0 340 252" role="img" aria-label={`${SKILLS.map((s, i) => `${s.label}: ${main.name} ${Math.round(a[i]!)}, ${other.name} ${Math.round(b[i]!)}`).join('. ')}. Out of 100 against ranked teammates.`}>
      {[100, 75, 50, 25].map((r) => <path key={r} d={shape(SKILLS.map(() => r))} className="ring" />)}
      {SKILLS.map((s, i) => <path key={s.skill} d={`M${CENTER.join(' ')}L${point(i, 100)}`} className="ring" />)}
      <path d={shape(b)} className="other" style={{ d: `path("${shape(b)}")` } as object} />
      <path d={shape(a)} className="main" style={{ d: `path("${shape(a)}")` } as object} />
      {a.map((v, i) => { const [cx, cy] = point(i, v).split(' '); return <circle key={i} cx={cx} cy={cy} r={4} className="main-dot" /> })}
      {SKILLS.map((s, i) => <text key={s.skill} x={LABEL_AT[i]![0]} y={LABEL_AT[i]![1]} textAnchor="middle">{SHORT[s.skill]}</text>)}
    </svg>
  )
}

export function PercentileBars({ main, other }: { main: Series; other: Series }) {
  return (
    <ul className="pct-bars">
      {SKILLS.map((s, i) => {
        const [a, b] = [main.values[i] ?? null, other.values[i] ?? null]
        return (
          <li key={s.skill}>
            <span>{SHORT[s.skill]}</span>
            <span className="pct" aria-hidden="true">{a !== null && <i style={{ width: `${Math.max(2, a)}%` }} />}{b !== null && <em style={{ left: `${b}%` }} />}</span>
            <small>{a === null ? 'Not ranked' : `${Math.round(a)} of 100`}</small>
          </li>
        )
      })}
    </ul>
  )
}

export const Key = ({ main, other }: { main: string; other: string }) => <p className="chart-key"><span className="main">{main}</span><span className="other">{other}</span></p>

const valuesOf = (p: PlayerView) => SKILLS.map((s) => p.metrics[s.skill].percentile)
export const complete = (...series: Series[]): boolean => series.every((s) => s.values.every((v) => v !== null))
export const playerSeries = (p: PlayerView): Series => ({ name: p.name, values: valuesOf(p) })

/** One player against the team: who they are, where they are strong, and how much evidence there is. */
export function Profile({ player: p, model, focus, onDetail, onCompare, query }: {
  player: PlayerView; model: ReportModel; focus: Skill | null; onDetail: (skill: Skill) => void; onCompare: () => void; query: string
}) {
  const [bars, setBars] = useState(false)
  const main = playerSeries(p)
  const team: Series = { name: 'Team average', values: SKILLS.map((s) => model.team[s.skill]) }
  const full = complete(main, team)
  const small = SKILLS.every((s) => model.boards[s.skill].ranked.length < MIN_POOL)
  return (
    <>
      <div className="identity">
        <div className="identity-art" aria-hidden="true" />
        {p.photo ? <img src={p.photo} alt="" /> : <span className="identity-number" aria-hidden="true">{jerseyText(p.jersey, p.name)}</span>}
        <div>
          {(p.jersey || !p.active) && <p>{[p.jersey && `#${p.jersey}`, !p.active && 'Inactive'].filter(Boolean).join(', ')}</p>}
          <h2 className={p.name.split(/[ -]/).some((w) => w.length > 13) ? 'long-name' : ''}>{p.name}</h2>
          <p className="identity-meta">{count(p.reps, 'passing rep')}{p.practices > 0 && ` · ${count(p.practices, 'practice')}`}</p>
        </div>
      </div>
      <div className="profile-body">
        <div className="profile-head">
          <h3>Skill profile</h3>
          {full && (
            <div className="toggle" role="group" aria-label="Chart type">
              <button aria-pressed={!bars} aria-label="Radar chart" title="Radar chart" onClick={() => setBars(false)}><Icon name="radar" size={17} /></button>
              <button aria-pressed={bars} aria-label="Bar chart" title="Bar chart" onClick={() => setBars(true)}><Icon name="bars" size={17} /></button>
            </div>
          )}
        </div>
        {small ? <p className="quiet">Too few ranked players for a chart yet.</p> : (
          <>
            {full && !bars ? <Radar main={main} other={team} /> : <PercentileBars main={main} other={team} />}
            <Key main={p.name} other="Team average" />
            <p className="chart-note">Farther out is better, against ranked teammates.{!full && ' The radar needs enough reps in all five skills.'}</p>
          </>
        )}
        <table className="breakdown">
          <caption className="sr">{p.name} beside the team</caption>
          <thead><tr><th scope="col">Skill</th><th scope="col">Player</th><th scope="col">Team</th><th scope="col">Rank</th><th scope="col">Reps</th></tr></thead>
          <tbody>
            {SKILLS.map(({ skill }) => {
              const m = p.metrics[skill]
              const b = model.boards[skill]
              return (
                <tr key={skill} className={skill === focus ? 'focus' : ''}>
                  <th scope="row">{m.entry ? <button className="link" onClick={() => onDetail(skill)}>{SHORT[skill]}</button> : SHORT[skill]}</th>
                  <td><b>{m.text}</b></td>
                  <td>{skill === 'short-court' ? '' : b.averageText}</td>
                  <td>{!m.entry ? '–' : m.entry.rank === null ? 'Few' : `${ordinal(m.entry.rank)}/${b.ranked.length}`}</td>
                  <td>{m.entry?.n ?? 0}</td>
                </tr>
              )
            })}
          </tbody>
        </table>
        <div className="profile-actions">
          <button className="dark" onClick={onCompare}><Icon name="compare" />Compare</button>
          <a className="button" href={`#/reports/${p.id}${query}`}>Full profile</a>
        </div>
      </div>
    </>
  )
}
