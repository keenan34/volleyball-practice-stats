import {
  floatTopspinDifference, isServeType, scoreReps, type PassingMetrics, type ServeType,
} from '../scoring/scoring'
import type { Player, PracticeBundle, Reception, ReportSettings, Target } from '../storage/types'

export interface ReportFilter {
  practiceId: string | null
  from: string | null
  to: string | null
  serveType: ServeType | null
}

export interface PasserRow {
  playerId: string
  label: string
  jersey: string
  float: PassingMetrics
  topspin: PassingMetrics
  difference: number | null
}

const isDate = (v: string | null): v is string => v !== null && /^\d{4}-\d{2}-\d{2}$/.test(v)

export function readFilter(query: string): ReportFilter {
  const q = new URLSearchParams(query)
  const date = (key: string) => (isDate(q.get(key)) ? q.get(key) : null)
  const serve = q.get('serve')
  return {
    practiceId: q.get('practice') || null,
    from: date('from'),
    to: date('to'),
    serveType: isServeType(serve) ? serve : null,
  }
}

export function writeFilter(f: ReportFilter): string {
  const q = new URLSearchParams()
  if (f.practiceId) q.set('practice', f.practiceId)
  if (f.from) q.set('from', f.from)
  if (f.to) q.set('to', f.to)
  if (f.serveType) q.set('serve', f.serveType)
  return q.size ? `?${q}` : ''
}

/** Finished practices only, so a half-recorded practice never skews an average. Dates are inclusive. */
export const filterPractices = (bundles: readonly PracticeBundle[], f: ReportFilter): PracticeBundle[] =>
  bundles.filter(
    ({ practice: p }) =>
      p.status === 'finished' &&
      (!f.practiceId || p.id === f.practiceId) &&
      (!f.from || p.localDate >= f.from) &&
      (!f.to || p.localDate <= f.to),
  )

export const allReps = (bundles: readonly PracticeBundle[]): Reception[] => bundles.flatMap((b) => b.receptions)

/** One row for everyone in a chosen lineup. Uses the current roster name when there is one. */
export function passerRows(bundles: readonly PracticeBundle[], players: readonly Player[]): PasserRow[] {
  const names = new Map<string, { label: string; jersey: string }>()
  for (const { drills } of bundles) {
    for (const drill of drills) for (const e of drill.lineup) names.set(e.playerId, e)
  }
  for (const p of players) if (names.has(p.id)) names.set(p.id, { label: p.displayName, jersey: p.jersey })
  const reps = allReps(bundles)
  return [...names].map(([playerId, { label, jersey }]) => {
    const float = scoreReps(reps, { playerId, serveType: 'float' })
    const topspin = scoreReps(reps, { playerId, serveType: 'topspin' })
    return { playerId, label, jersey, float, topspin, difference: floatTopspinDifference(float, topspin) }
  })
}

/** Lowest average first, so whoever may need reps is at the top. Players without reps go last. */
export const lowestFirst = (rows: readonly PasserRow[], serve: ServeType): PasserRow[] =>
  [...rows].sort(
    (a, b) =>
      (a[serve].meanGrade ?? Infinity) - (b[serve].meanGrade ?? Infinity) ||
      b[serve].reps - a[serve].reps ||
      a.label.localeCompare(b.label),
  )

export type Standing = 'none' | 'limited' | 'low' | 'middle' | 'strong' | 'unrated'

export function standing(m: PassingMetrics, target: Target | undefined, minReps: number): Standing {
  if (m.meanGrade === null) return 'none'
  if (m.reps < minReps) return 'limited'
  if (!target) return 'unrated'
  if (m.meanGrade > target.strong) return 'strong'
  return m.meanGrade < target.low ? 'low' : 'middle'
}

/** The lowest average backed by enough reps, or null when nobody has enough yet. */
export const lowestWithEvidence = (
  rows: readonly PasserRow[],
  serve: ServeType,
  { minReps }: ReportSettings,
): PasserRow | null => lowestFirst(rows, serve).find((r) => r[serve].reps >= minReps) ?? null
