import { useState, useSyncExternalStore, type CSSProperties } from 'react'
import { isMoving, move } from '../app/motion'
import { Face } from '../app/ui'
import { ordinal, placeOnCourt, SKILLS, skillInfo, type Board, type Entry, type Skill } from './board'

const phone = matchMedia('(max-width: 620px)')
const usePhone = () => useSyncExternalStore((f) => { phone.addEventListener('change', f); return () => phone.removeEventListener('change', f) }, () => phone.matches)

const surname = (label: string) => label.split(' ').at(-1)
export const describe = (e: Entry, of: number): string =>
  e.rank === null ? e.toneText : `${ordinal(e.rank)} of ${of}, ${e.toneText.toLowerCase()}`

export function Segments<T extends string>({ label, options, value, onChange }: {
  label: string; options: readonly { value: T; label: string }[]; value: T; onChange: (value: T) => void
}) {
  return (
    <div className="segments" role="group" aria-label={label}>
      {options.map((o) => (
        <button key={o.value} type="button" aria-pressed={o.value === value} onClick={() => o.value !== value && move(() => onChange(o.value))}>{o.label}</button>
      ))}
    </div>
  )
}

export const SkillSwitch = ({ skills, value, onChange }: { skills: readonly Skill[]; value: Skill; onChange: (s: Skill) => void }) => (
  <Segments label="Skill" value={value} onChange={onChange} options={SKILLS.filter((s) => skills.includes(s.skill)).map((s) => ({ value: s.skill, label: s.label }))} />
)

/** Everyone on a court. The net is the team average, so whoever is right of it is better than the team. */
export function Court({ board, query = '' }: { board: Board; query?: string }) {
  const narrow = usePhone()
  const [entering] = useState(() => !isMoving())
  const width = narrow ? 18 : 8.4
  const placed = placeOnCourt(board.ranked, width)
  const lanes = placed.map((p) => p.lane)
  const [top, bottom] = [Math.min(0, ...lanes), Math.max(0, ...lanes)]
  const even = board.skill === 'short-court'
  return (
    <figure className={`court-wrap${entering ? ' entering' : ''}`} aria-label={`${skillInfo(board.skill).label}: everyone against the team average`}>
      <div className="court-ends" aria-hidden="true">
        <span>Worse</span>
        <span className="net-label">{even ? 'Even record' : 'Team average'} <b>{board.averageText}</b></span>
        <span>Better</span>
      </div>
      <div className="court" style={{ '--lanes': bottom - top + 1, '--token': `${width}%` } as CSSProperties}>
        <i className="net" aria-hidden="true" />
        {placed.length === 0 && <p>Nobody has {board.minReps} {board.unit} yet. Everyone starts on the bench.</p>}
        <ul>
          {placed.map(({ entry: e, x, lane }, i) => (
            <li key={e.playerId} style={{ left: `${x}%`, '--lane': lane - top, '--from': `${(50 - x) / width * 100}%`, '--i': i, viewTransitionName: `player-${e.playerId}` } as CSSProperties}>
              <a className={`token ${e.tone}`} href={`#/reports/${e.playerId}${query}`} aria-label={`${e.label}, ${e.text}, ${describe(e, board.ranked.length)}`} title={`${e.label}: ${e.text} over ${e.n} ${board.unit}`}>
                <Face photo={e.photo} number={e.jersey} label={e.label} />
                <b>{surname(e.label)} <em>{e.text}</em></b>
              </a>
            </li>
          ))}
        </ul>
      </div>
      {board.bench.length > 0 && (
        <figcaption className="bench-line">
          <span>Bench: under {board.minReps} {board.unit}</span>
          {board.bench.map((e) => <a key={e.playerId} href={`#/reports/${e.playerId}${query}`}>{surname(e.label)} <b>{e.text}</b></a>)}
        </figcaption>
      )}
    </figure>
  )
}

/** Left of the middle is below average, right is above. */
export const GapBar = ({ entry }: { entry: Entry }) => (
  <span className={`gap-bar ${entry.tone ?? 'limited'}`} aria-hidden="true">
    <i style={{ left: `${50 + Math.min(0, entry.offset) * 50}%`, width: `${Math.abs(entry.offset) * 50}%`, transformOrigin: entry.offset < 0 ? 'right' : 'left' }} />
  </span>
)

export const ToneTag = ({ entry }: { entry: Entry }) => <span className={`tag ${entry.tone ?? 'limited'}`}>{entry.toneText}</span>

/** Best to worst, with each player's distance from the average. */
export function Ladder({ board, change }: { board: Board; change?: (e: Entry) => number | null }) {
  return (
    <ol className="ladder">
      {board.entries.map((e) => {
        const c = change?.(e) ?? null
        return (
          <li key={e.playerId} style={{ viewTransitionName: `row-${e.playerId}` } as CSSProperties}>
            <span className="rank">{e.rank ?? '–'}</span>
            <a href={`#/reports/${e.playerId}`}><Face photo={e.photo} number={e.jersey} label={e.label} /><span>{e.label}<small>{e.n} {e.n === 1 ? board.unit.slice(0, -1) : board.unit}</small></span></a>
            <GapBar entry={e} />
            <b className="mean">{e.text}</b>
            <span className="verdict">
              <ToneTag entry={e} />
              {c !== null && <small>{Math.abs(c) < 0.005 ? 'Same as usual' : `${Math.abs(c).toFixed(2)} ${c > 0 ? 'better' : 'worse'} than usual`}</small>}
            </span>
          </li>
        )
      })}
    </ol>
  )
}
