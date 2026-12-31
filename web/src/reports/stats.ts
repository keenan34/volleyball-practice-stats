import type { AttackContext, HistoricalStat, History, Player, StatKind } from '../storage/types'

export type StatView = 'attacking' | 'serving' | 'short-court'
export type ReportView = 'players' | 'passing' | StatView
export const VIEWS: { view: ReportView; label: string }[] = [
  { view: 'players', label: 'Overview' },
  { view: 'passing', label: 'Passing' }, { view: 'attacking', label: 'Attacking' },
  { view: 'serving', label: 'Serving' }, { view: 'short-court', label: 'Short court' },
]
export const KIND: Record<StatView, StatKind> = { attacking: 'attack', serving: 'serve', 'short-court': 'short-court' }
export const CONTEXTS: { context: AttackContext; label: string }[] = [
  { context: 'in', label: 'In system' }, { context: 'medium', label: 'Medium' }, { context: 'out', label: 'Out of system' },
]

/** Kills, errors and attempts; aces, errors and serves; or wins, losses and games. */
export interface Tally {
  good: number
  bad: number
  total: number
}
export interface StatRow {
  playerId: string
  label: string
  jersey: string
  all: Tally
  by: Record<AttackContext, Tally>
}

const none = (): Tally => ({ good: 0, bad: 0, total: 0 })
const plus = (a: Tally, b: Tally): Tally => ({ good: a.good + b.good, bad: a.bad + b.bad, total: a.total + b.total })
const rate = (n: number, total: number): number | null => (total === 0 ? null : n / total)

/** (kills − errors) ÷ attempts, or (aces − errors) ÷ serves. */
export const efficiency = (t: Tally): number | null => rate(t.good - t.bad, t.total)
export const inRate = (t: Tally): number | null => rate(t.total - t.bad, t.total)
export const goodRate = (t: Tally): number | null => rate(t.good, t.total)
export const badRate = (t: Tally): number | null => rate(t.bad, t.total)
export const headline = (view: StatView, t: Tally): number | null => (view === 'short-court' ? goodRate(t) : efficiency(t))

/** Volleyball style: .294, −.068 and 1.000. */
export function formatEfficiency(value: number | null): string {
  if (value === null) return '–'
  const text = Math.abs(value).toFixed(3).replace(/^0/, '')
  return value < 0 && text !== '.000' ? `−${text}` : text
}
export const formatPercent = (value: number | null): string => (value === null ? '–' : `${Math.round(value * 100)}%`)

/** One row per player, best first. */
export function statRows(history: History | null, players: readonly Player[], view: StatView): StatRow[] {
  const names = new Map(players.map((p) => [p.id, p]))
  const rows = new Map<string, StatRow>()
  for (const s of history?.stats.filter((x: HistoricalStat) => x.kind === KIND[view]) ?? []) {
    const p = names.get(s.playerId)
    const row = rows.get(s.playerId) ?? {
      playerId: s.playerId, label: p?.displayName ?? 'Unknown player', jersey: p?.jersey ?? '',
      all: none(), by: { in: none(), medium: none(), out: none() },
    }
    row.all = plus(row.all, s)
    if (s.context) row.by[s.context] = plus(row.by[s.context], s)
    rows.set(s.playerId, row)
  }
  return [...rows.values()].sort(
    (a, b) => (headline(view, b.all) ?? -9) - (headline(view, a.all) ?? -9) || b.all.total - a.all.total || a.label.localeCompare(b.label),
  )
}

export const teamRow = (rows: readonly StatRow[]): Pick<StatRow, 'all' | 'by'> =>
  rows.reduce<Pick<StatRow, 'all' | 'by'>>(
    (t, r) => ({ all: plus(t.all, r.all), by: { in: plus(t.by.in, r.by.in), medium: plus(t.by.medium, r.by.medium), out: plus(t.by.out, r.by.out) } }),
    { all: none(), by: { in: none(), medium: none(), out: none() } },
  )
