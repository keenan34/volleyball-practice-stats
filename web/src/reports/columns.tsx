import type { ReactNode } from 'react'
import { floatTopspinDifference, SERVE_LABEL, type PassingMetrics, type ServeType } from '../scoring/scoring'
import type { Skill } from './board'
import { GradeBar } from './GradeBar'
import { scoreSessions } from './passing'
import { byNumber, type PlayerView, type ReportModel } from './reportModel'
import {
  badRate, CONTEXTS, efficiency, formatEfficiency, formatPercent, goodRate, inRate, teamRow, type ReportView, type StatRow, type StatView,
} from './stats'

export interface Column {
  id: string
  head: string
  /** Shorter, for a phone. */
  short: string
  /** Said in full by screen readers where the heading alone is unclear. */
  spoken?: string
  /** Set on a column that shows a ranked result. */
  skill?: Skill
  value?: (p: PlayerView) => number | null
  show: (p: PlayerView) => ReactNode
  team: ReactNode
  /** Left out where space is short, and shown under Breakdown on a phone. */
  extra?: boolean
}

export const SHORT: Record<Skill, string> = { topspin: 'Topspin', float: 'Float', attacking: 'Attack', serving: 'Serve', 'short-court': 'Short court' }
export const QA: Record<Skill, string> = { topspin: 'topspin', float: 'float', attacking: 'attack', serving: 'serve', 'short-court': 'shortCourt' }
export const signed = (value: number | null): string =>
  value === null ? '–' : `${value > 0 ? '+' : value < 0 ? '−' : ''}${Math.abs(value).toFixed(2)}`

const metric = (m: ReportModel, skill: Skill): Column => ({
  id: skill, head: SHORT[skill], short: skill === 'short-court' ? 'W–L' : SHORT[skill], skill,
  value: (p) => p.metrics[skill].entry?.value ?? null, show: (p) => p.metrics[skill].text,
  team: skill === 'short-court' ? '' : m.boards[skill].averageText,
})

export function columnsFor(view: ReportView, m: ReportModel, serve: ServeType | null): Column[] {
  if (view === 'players') return (['topspin', 'float', 'attacking', 'serving', 'short-court'] as const).map((s) => metric(m, s))
  if (view === 'passing') {
    const team = { float: scoreSessions(m.sessions, { serveType: 'float' }), topspin: scoreSessions(m.sessions, { serveType: 'topspin' }) }
    const serves: ServeType[] = serve ? [serve] : ['topspin', 'float']
    const bar = (x: PassingMetrics | undefined) => (x?.reps ? <GradeBar m={x} /> : '–')
    return [
      ...serves.flatMap((s): Column[] => {
        const name = SERVE_LABEL[s]
        return [
          metric(m, s),
          { id: `${s}-reps`, head: 'Reps', short: 'Reps', spoken: `${name} reps`, value: (p) => p.passing?.[s].reps ?? null, show: (p) => p.passing?.[s].reps ?? '–', team: team[s].reps },
          { id: `${s}-grades`, head: 'Grades', short: `${name} grades`, spoken: `${name} grades, 0 to 3`, show: (p) => bar(p.passing?.[s]), team: bar(team[s]), extra: true },
        ]
      }),
      ...(serves.length === 2 ? [{
        id: 'gap', head: 'Gap', short: 'Gap', spoken: 'Float minus topspin', value: (p: PlayerView) => p.passing?.difference ?? null,
        show: (p: PlayerView) => signed(p.passing?.difference ?? null), team: signed(floatTopspinDifference(team.float, team.topspin)),
      }] : []),
    ]
  }
  const stat = view as StatView
  const all = m.roster.flatMap((p) => p.stats[stat] ?? [])
  const team = all.length > 0 && stat !== 'short-court' ? teamRow(all) : null
  const col = (id: string, head: string, short: string, get: (r: Pick<StatRow, 'all' | 'by'>) => number | null, text: (v: number | null) => ReactNode = (v) => v ?? '–', more: Partial<Column> = {}): Column => ({
    id, head, short, value: (p) => (p.stats[stat] ? get(p.stats[stat]) : null), show: (p) => (p.stats[stat] ? text(get(p.stats[stat])) : '–'), team: team ? text(get(team)) : '', ...more,
  })
  if (stat === 'attacking') {
    return [
      metric(m, stat), col('kills', 'Kills', 'Kills', (r) => r.all.good), col('errors', 'Errors', 'Errors', (r) => r.all.bad), col('attempts', 'Attempts', 'Swings', (r) => r.all.total, undefined, { spoken: 'Attempts' }),
      col('kill-rate', 'Kill %', 'Kill %', (r) => goodRate(r.all), formatPercent),
      col('error-rate', 'Error %', 'Error %', (r) => badRate(r.all), formatPercent, { extra: true }),
      ...CONTEXTS.map(({ context, label }): Column => col(context, label, label, (r) => efficiency(r.by[context]), formatEfficiency, {
        extra: true, show: (p) => { const t = p.stats.attacking?.by[context]; return t?.total ? <>{formatEfficiency(efficiency(t))} <small>of {t.total}</small></> : '–' },
      })),
    ]
  }
  if (stat === 'serving') {
    return [
      metric(m, stat), col('aces', 'Aces', 'Aces', (r) => r.all.good), col('errors', 'Errors', 'Errors', (r) => r.all.bad), col('serves', 'Serves', 'Serves', (r) => r.all.total),
      col('ace-rate', 'Ace %', 'Ace %', (r) => goodRate(r.all), formatPercent), col('in', 'Serves in', 'Serves in', (r) => inRate(r.all), formatPercent, { extra: true }),
    ]
  }
  return [
    metric(m, stat), col('wins', 'Wins', 'Wins', (r) => r.all.good), col('losses', 'Losses', 'Losses', (r) => r.all.bad),
    col('games', 'Games', 'Games', (r) => r.all.total), col('win-rate', 'Win %', 'Win %', (r) => goodRate(r.all), formatPercent),
  ]
}

/** The sort that puts whoever needs the most work first. */
export const NEEDS = 'needs'
export const needsWork = (p: PlayerView): Skill[] => (Object.keys(SHORT) as Skill[]).filter((s) => p.metrics[s].entry?.tone === 'low')
/** Average place among ranked teammates, so equal counts are settled by who is further behind. */
const standing = (p: PlayerView): number => {
  const all = Object.values(p.metrics).flatMap((x) => x.percentile ?? [])
  return all.length ? all.reduce((a, b) => a + b, 0) / all.length : Infinity
}

export interface Sort { id: string; /** Best or highest first. For the player column, lowest number first. */ first: boolean }

/** Ranked players, then small samples, then nobody's data: a low count never looks like a high rank in either direction. */
export function sortPlayers(players: readonly PlayerView[], columns: readonly Column[], sort: Sort, m: ReportModel): PlayerView[] {
  const by = sort.first ? 1 : -1
  if (sort.id === NEEDS) {
    // Someone with no ranked result has not been judged, so they stay last in either direction.
    const known = (p: PlayerView) => Number(standing(p) !== Infinity)
    return [...players].sort((a, b) => Number(b.active) - Number(a.active) || known(b) - known(a)
      || by * (needsWork(b).length - needsWork(a).length || (known(a) ? standing(a) - standing(b) : 0)) || byNumber(a, b))
  }
  const column = columns.find((c) => c.id === sort.id)
  if (!column?.value) return [...players].sort((a, b) => Number(b.active) - Number(a.active) || by * byNumber(a, b))
  if (column.skill) {
    const board = m.boards[column.skill]
    const at = new Map(board.entries.map((e, i) => [e.playerId, i]))
    const tier = (p: PlayerView) => ['qualified', 'limited', 'missing'].indexOf(p.metrics[board.skill].evidence)
    return [...players].sort((a, b) => tier(a) - tier(b) || by * ((at.get(a.id) ?? 0) - (at.get(b.id) ?? 0)) || byNumber(a, b))
  }
  return [...players].sort((a, b) => {
    const [x, y] = [column.value!(a), column.value!(b)]
    if (x === null || y === null) return Number(x === null) - Number(y === null) || byNumber(a, b)
    return by * (y - x) || byNumber(a, b)
  })
}
