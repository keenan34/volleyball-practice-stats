import { formatGrade, SERVE_LABEL, SERVE_TYPES, type PassingMetrics, type ServeType } from '../scoring/scoring'
import type { Target } from '../storage/types'

/** Float (white) and topspin (black) averages on one 0 to 3 line. The wider the gap, the bigger the topspin problem. */
export function PracticeLane({ m }: { m: Record<ServeType, PassingMetrics> }) {
  const at = SERVE_TYPES.flatMap((s) => (m[s].meanGrade === null ? [] : [{ s, x: (m[s].meanGrade! / 3) * 100 }]))
  const xs = at.map((p) => p.x)
  return (
    <span className="practice-lane">
      <span className="lane" aria-hidden="true">
        {at.length === 2 && <i className="link" style={{ left: `${Math.min(...xs)}%`, width: `${Math.max(...xs) - Math.min(...xs)}%` }} />}
        {at.map((p) => <i key={p.s} className={`dot ${p.s}`} style={{ left: `${p.x}%` }} />)}
      </span>
      <span className="lane-text">
        {SERVE_TYPES.map((s) => m[s].meanGrade !== null && <span key={s}>{SERVE_LABEL[s]} <b>{formatGrade(m[s].meanGrade)}</b></span>)}
      </span>
    </span>
  )
}

/** The team against the coach's targets. */
export function TeamMeter({ serve, m, target }: { serve: ServeType; m: PassingMetrics; target?: Target }) {
  if (m.meanGrade === null) return null
  const tone = !target ? '' : m.meanGrade > target.strong ? 'strong' : m.meanGrade < target.low ? 'low' : 'middle'
  return (
    <div className="meter">
      <h3>{SERVE_LABEL[serve]}</h3>
      <b className="meter-value">{formatGrade(m.meanGrade)}</b>
      <span className="meter-track" aria-hidden="true">
        {target && <><i className="zone low" style={{ width: `${(target.low / 3) * 100}%` }} /><i className="zone middle" style={{ width: `${((target.strong - target.low) / 3) * 100}%` }} /><i className="zone strong" /></>}
        <i className="pin" style={{ left: `${(m.meanGrade / 3) * 100}%` }} />
      </span>
      <p>
        {tone && <span className={`tag ${tone}`}>{{ strong: 'Strong', middle: 'In between', low: 'Needs work' }[tone]}</span>}
        <span>{m.reps.toLocaleString('en-US')} reps</span>
        <span>Grade 0 on {Math.round((m.zeroRate ?? 0) * 100)}%</span>
      </p>
    </div>
  )
}
