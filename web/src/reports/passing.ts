import {
  countGrades, floatTopspinDifference, isServeType, metrics, SERVE_TYPES,
  type GradeCounts, type PassingMetrics, type ServeType,
} from '../scoring/scoring'
import type { History, Player, PracticeBundle, ReportSettings, Target } from '../storage/types'

/** A practice recorded here, one day from the Excel sheet, or its undated reps. */
export interface Session {
  id: string
  source: 'app' | 'excel'
  localDate: string | null
  title: string
  passers: Map<string, { label: string; jersey: string }>
  counts: Map<string, GradeCounts>
}

export interface ReportFilter {
  sessionId: string | null
  from: string | null
  to: string | null
  /** Only this many of the newest dated practices. */
  last: number | null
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

const countKey = (playerId: string, serve: ServeType) => `${playerId}/${serve}`
const zero = (): GradeCounts => ({ n0: 0, n1: 0, n2: 0, n3: 0 })
const add = (a: GradeCounts, b: GradeCounts): GradeCounts => ({
  n0: a.n0 + b.n0, n1: a.n1 + b.n1, n2: a.n2 + b.n2, n3: a.n3 + b.n3,
})

/** Finished practices only, so a half-recorded practice never skews an average. Oldest first. */
export function buildSessions(
  bundles: readonly PracticeBundle[],
  history: History | null,
  players: readonly Player[],
): Session[] {
  const current = new Map(players.map((p) => [p.id, { label: p.displayName, jersey: p.jersey }]))
  const sessions: Session[] = []
  for (const { practice, drills, receptions } of bundles) {
    if (practice.status !== 'finished') continue
    const s: Session = {
      id: practice.id, source: 'app', localDate: practice.localDate,
      title: drills.map((d) => d.name).join(', '), passers: new Map(), counts: new Map(),
    }
    // The current roster name wins, so one player never appears under two names.
    for (const d of drills) for (const e of d.lineup) if (e.active || receptions.some((r) => r.drillId === d.id && r.playerId === e.playerId)) s.passers.set(e.playerId, current.get(e.playerId) ?? e)
    for (const playerId of s.passers.keys()) {
      for (const serve of SERVE_TYPES) {
        s.counts.set(
          countKey(playerId, serve),
          countGrades(receptions.filter((r) => r.playerId === playerId && r.serveType === serve)),
        )
      }
    }
    sessions.push(s)
  }
  if (history) {
    const byDate = new Map<string | null, Session>()
    const day = (localDate: string | null): Session => {
      let s = byDate.get(localDate)
      if (!s) {
        s = {
          id: `excel-${localDate ?? 'undated'}`, source: 'excel', localDate,
          title: localDate ? 'Excel' : 'Excel, no date', passers: new Map(), counts: new Map(),
        }
        byDate.set(localDate, s)
      }
      return s
    }
    const put = (localDate: string | null, playerId: string, serve: ServeType, counts: GradeCounts) => {
      const s = day(localDate)
      s.passers.set(playerId, current.get(playerId) ?? { label: 'Unknown passer', jersey: '' })
      const k = countKey(playerId, serve)
      s.counts.set(k, add(s.counts.get(k) ?? zero(), counts))
    }
    for (const r of history.reps) put(r.localDate, r.playerId, r.serveType, { ...zero(), [`n${r.grade}`]: 1 })
    for (const c of history.counts) put(c.localDate ?? null, c.playerId, c.serveType, { n0: c.n0, n1: c.n1, n2: c.n2, n3: c.n3 })
    // A day may have attacking or serving and no passing. It is still a practice.
    for (const s of history.stats) if (s.localDate) day(s.localDate)
    sessions.push(...byDate.values())
  }
  // Undated reps come first because they cannot be placed on the calendar.
  return sessions.sort((a, b) => (a.localDate ?? '').localeCompare(b.localDate ?? ''))
}

const isDate = (v: string | null): v is string => v !== null && /^\d{4}-\d{2}-\d{2}$/.test(v)

export function readFilter(query: string): ReportFilter {
  const q = new URLSearchParams(query)
  const date = (key: string) => (isDate(q.get(key)) ? q.get(key) : null)
  const serve = q.get('serve')
  const last = Number(q.get('last'))
  return {
    sessionId: q.get('practice') || null,
    from: date('from'),
    to: date('to'),
    last: Number.isInteger(last) && last > 0 ? last : null,
    serveType: isServeType(serve) ? serve : null,
  }
}

export function writeFilter(f: ReportFilter): string {
  const q = new URLSearchParams()
  if (f.sessionId) q.set('practice', f.sessionId)
  if (f.from) q.set('from', f.from)
  if (f.to) q.set('to', f.to)
  if (f.last) q.set('last', String(f.last))
  if (f.serveType) q.set('serve', f.serveType)
  return q.size ? `?${q}` : ''
}

/** Dates are inclusive. Undated reps are left out as soon as a date is chosen. */
export function filterSessions(sessions: readonly Session[], f: ReportFilter): Session[] {
  const newest = f.last ? new Set(sessions.filter((s) => s.localDate !== null).slice(-f.last)) : null
  return sessions.filter(
    (s) =>
      (!newest || newest.has(s)) &&
      (!f.sessionId || s.id === f.sessionId) &&
      (!f.from || (s.localDate !== null && s.localDate >= f.from)) &&
      (!f.to || (s.localDate !== null && s.localDate <= f.to)),
  )
}

/** True when nothing narrows the practices. Only then can undated Excel totals be shown beside them. */
export const isAllPractices = (f: ReportFilter): boolean => !f.sessionId && !f.from && !f.to && !f.last

export function scoreSessions(
  sessions: readonly Session[],
  want: { playerId?: string; serveType: ServeType },
): PassingMetrics {
  let total = zero()
  for (const s of sessions) {
    for (const playerId of want.playerId ? [want.playerId] : s.passers.keys()) {
      total = add(total, s.counts.get(countKey(playerId, want.serveType)) ?? zero())
    }
  }
  return metrics(total)
}

/** One row for everyone in the chosen sessions. */
export function passerRows(sessions: readonly Session[]): PasserRow[] {
  const names = new Map(sessions.flatMap((s) => [...s.passers]))
  return [...names].map(([playerId, { label, jersey }]) => {
    const float = scoreSessions(sessions, { playerId, serveType: 'float' })
    const topspin = scoreSessions(sessions, { playerId, serveType: 'topspin' })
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
