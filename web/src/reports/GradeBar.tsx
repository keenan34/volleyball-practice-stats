import { GRADES, type PassingMetrics } from '../scoring/scoring'

export function GradeBar({ m }: { m: PassingMetrics }) {
  return (
    <span className="bar" aria-hidden="true">
      {GRADES.map((g) => m[`n${g}`] > 0 && <i key={g} className={`g${g}`} style={{ flexGrow: m[`n${g}`] }} />)}
    </span>
  )
}
