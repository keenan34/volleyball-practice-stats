import { rolesOf, type Role } from '../lineups/rotation'
import type { ServeType } from '../scoring/scoring'
import type { Availability, AvailabilityStatus, History } from '../storage/types'
import { buildBoard, isPassing, SKILLS, type Board, type BoardData, type Entry, type Skill } from './board'
import { isAllPractices, passerRows, scoreSessions, type PasserRow, type ReportFilter, type Session } from './passing'
import { statRows, type StatRow, type StatView } from './stats'

export interface Metric {
  skill: Skill
  entry: Entry | null
  /** As coaches say it: an average, an efficiency, or wins–losses. */
  text: string
  /** Missing means nothing was recorded. Limited means too little to rank fairly. */
  evidence: 'missing' | 'limited' | 'qualified'
  /** 0 to 100 among the ranked players, for charts only. */
  percentile: number | null
}
export interface PlayerView {
  id: string
  name: string
  jersey: string
  photo?: string
  active: boolean
  /** Set when marked out or limited. It never changes a rank. */
  status?: AvailabilityStatus
  position?: string
  height?: string
  year?: string
  metrics: Record<Skill, Metric>
  passing: PasserRow | null
  stats: Record<StatView, StatRow | null>
  practices: number
  reps: number
}
export interface ReportModel {
  boards: Record<Skill, Board>
  /** Where the team average falls on the same 0 to 100 scale. */
  team: Record<Skill, number | null>
  roster: PlayerView[]
  sessions: readonly Session[]
  /** False while a narrower range hides the undated Excel totals. */
  hasTotals: boolean
}

/** Fewer ranked players than this and a relative chart would say more than the data does. */
export const MIN_POOL = 3

/** The share of values below x, plus half of those equal to it. */
export function midrank(values: readonly number[], x: number): number {
  const below = values.filter((v) => v < x - 1e-9).length
  const tied = values.filter((v) => Math.abs(v - x) <= 1e-9).length
  return (100 * (below + tied / 2)) / values.length
}

const perSkill = <T>(make: (skill: Skill) => T): Record<Skill, T> =>
  Object.fromEntries(SKILLS.map(({ skill }) => [skill, make(skill)])) as Record<Skill, T>

export function filterHistoryStats(history: History | null, chosen: readonly Session[], filter: ReportFilter): History | null {
  if (!history) return null
  if (isAllPractices(filter)) return history
  const dates = new Set(chosen.flatMap((s) => (s.localDate ? [s.localDate] : [])))
  const stats = history.stats.filter((s) => {
    if (!s.localDate) return false
    if (filter.sessionId) return `excel-${s.localDate}` === filter.sessionId
    if (filter.last) return dates.has(s.localDate)
    return (!filter.from || s.localDate >= filter.from) && (!filter.to || s.localDate <= filter.to)
  })
  return stats.length > 0 ? { ...history, stats } : null
}

/** Everything the table, phone list, player panel and comparison show, so they can never disagree. */
export function buildReport(data: BoardData & { availability?: readonly Availability[] }, filter: ReportFilter): ReportModel {
  const { chosen, players } = data
  const history = filterHistoryStats(data.history, chosen, filter)
  const hasTotals = history !== null && (isAllPractices(filter) || history.stats.length > 0)
  const boards = perSkill((skill) => buildBoard(skill, { ...data, history }))
  const pools = perSkill((skill) => boards[skill].ranked.map((e) => e.value))
  const percentile = (skill: Skill, value: number | null) =>
    value === null || pools[skill].length < MIN_POOL ? null : midrank(pools[skill], value)
  const passers = new Map(passerRows(chosen).map((r) => [r.playerId, r]))
  const totals = { attacking: statRows(history, players, 'attacking'), serving: statRows(history, players, 'serving'), 'short-court': statRows(history, players, 'short-court') }
  const known = new Map(players.map((p) => [p.id, p]))
  const seen = new Map<string, { label: string; jersey: string }>()
  for (const { skill } of SKILLS) for (const e of boards[skill].entries) seen.set(e.playerId, e)
  for (const r of passers.values()) seen.set(r.playerId, r)
  for (const p of players) if (p.active) seen.set(p.id, { label: p.displayName, jersey: p.jersey })

  const roster = [...seen].map(([id, who]): PlayerView => {
    const player = known.get(id)
    const stat = (view: StatView) => totals[view].find((r) => r.playerId === id) ?? null
    const stats = { attacking: stat('attacking'), serving: stat('serving'), 'short-court': stat('short-court') }
    const passing = passers.get(id) ?? null
    return {
      id, name: player?.displayName ?? who.label, jersey: player?.jersey ?? who.jersey, photo: player?.photo, active: player?.active ?? false, status: data.availability?.find((a) => a.id === id)?.status,
      position: player?.position, height: player?.height, year: player?.year,
      passing, stats, reps: passing ? passing.float.reps + passing.topspin.reps : 0,
      practices: chosen.filter((s) => s.localDate !== null && scoreBoth(s, id) > 0).length,
      metrics: perSkill((skill) => {
        const entry = boards[skill].entries.find((e) => e.playerId === id) ?? null
        const record = stats['short-court']?.all
        return {
          skill, entry,
          text: !entry ? '–' : skill === 'short-court' && record ? `${record.good}–${record.bad}` : entry.text,
          evidence: !entry ? 'missing' : entry.rank === null ? 'limited' : 'qualified',
          percentile: entry && entry.rank !== null ? percentile(skill, entry.value) : null,
        }
      }),
    }
  })
  return { boards, team: perSkill((skill) => percentile(skill, boards[skill].average)), roster: roster.sort(byNumber), sessions: chosen, hasTotals }
}

const scoreBoth = (s: Session, playerId: string): number =>
  scoreSessions([s], { playerId, serveType: 'float' }).reps + scoreSessions([s], { playerId, serveType: 'topspin' }).reps

const numberOf = (p: PlayerView) => (/^\d+$/.test(p.jersey) ? Number(p.jersey) : 999)
export const byNumber = (a: PlayerView, b: PlayerView): number =>
  Number(b.active) - Number(a.active) || numberOf(a) - numberOf(b) || a.name.localeCompare(b.name)

const plain = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()

export const POSITIONS: readonly { value: Role; label: string }[] = [
  { value: 'OH', label: 'OH' },
  { value: 'OPP', label: 'OPP' },
  { value: 'MB', label: 'MB' },
  { value: 'S', label: 'S' },
  { value: 'L', label: 'L/DS' },
]

export const positionsIn = (players: readonly PlayerView[]): { value: Role; label: string }[] =>
  POSITIONS.filter((o) => players.some((p) => rolesOf(p.position).includes(o.value)))

export const filterByPosition = (players: readonly PlayerView[], position: Role | ''): PlayerView[] =>
  position ? players.filter((p) => rolesOf(p.position).includes(position)) : [...players]

/** A name, part of one, or a whole number with or without #. Ranks never change, because they compare with the full team. */
export function searchPlayers(players: readonly PlayerView[], query: string): PlayerView[] {
  const q = plain(query.trim())
  if (!q) return [...players]
  return players.filter((p) => p.jersey === q.replace(/^#\s*/, '') || (!q.startsWith('#') && plain(p.name).includes(q)))
}

/** One point for each dated practice with reps. Undated reps count in totals but have no place on a timeline. */
export function trend(sessions: readonly Session[], serveType: ServeType, playerId?: string) {
  return sessions.flatMap((s) => {
    if (s.localDate === null) return []
    const m = scoreSessions([s], { playerId, serveType })
    return m.meanGrade === null ? [] : [{ id: s.id, date: s.localDate, value: m.meanGrade, reps: m.reps }]
  })
}

export const teamReps = (sessions: readonly Session[]): number =>
  scoreSessions(sessions, { serveType: 'float' }).reps + scoreSessions(sessions, { serveType: 'topspin' }).reps

/** The coach's rule for one skill, in words. */
export function ruleFor(board: Board, target: { low: number; strong: number } | undefined): string {
  if (isPassing(board.skill) && target) {
    return `Strong is above ${target.strong}. Needs work is below ${target.low}. Anything from ${target.low} to ${target.strong} is in between.`
  }
  if (board.skill === 'short-court') return 'Above average means winning more games than losing.'
  return `Compared with the team’s combined result, ${board.averageText}.`
}
