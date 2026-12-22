import { formatGrade, type ServeType } from '../scoring/scoring'
import type { History, Player, ReportSettings } from '../storage/types'
import { passerRows, scoreSessions, standing, type Session } from './passing'
import { efficiency, formatEfficiency, formatPercent, headline, statRows, teamRow, type StatView } from './stats'

export type Skill = ServeType | StatView
export const SKILLS: { skill: Skill; label: string; unit: string }[] = [
  { skill: 'topspin', label: 'Topspin', unit: 'reps' }, { skill: 'float', label: 'Float', unit: 'reps' },
  { skill: 'attacking', label: 'Attacking', unit: 'attempts' }, { skill: 'serving', label: 'Serving', unit: 'serves' },
  { skill: 'short-court', label: 'Short court', unit: 'games' },
]
export const skillInfo = (skill: Skill) => SKILLS.find((s) => s.skill === skill)!
export const isPassing = (skill: Skill): skill is ServeType => skill === 'topspin' || skill === 'float'

export type Tone = 'strong' | 'middle' | 'low'
export interface Entry {
  playerId: string
  label: string
  jersey: string
  photo?: string
  value: number
  text: string
  n: number
  /** Null until the player has enough reps for a fair ranking. */
  rank: number | null
  tone: Tone | null
  toneText: string
  /** −1 to 1: how far from the team average, against the player who is furthest from it. */
  offset: number
}
export interface Board {
  /** Whether the coach set targets for this skill. Without them, everyone is judged against the average. */
  hasTarget: boolean
  skill: Skill
  unit: string
  average: number | null
  averageText: string
  /** Best to worst, then everyone without enough reps. */
  entries: Entry[]
  ranked: Entry[]
  bench: Entry[]
  minReps: number
}

export interface BoardData {
  chosen: readonly Session[]
  history: History | null
  players: readonly Player[]
  settings: ReportSettings
}

const TARGET_TEXT: Record<Tone, string> = { strong: 'Strong', middle: 'In between', low: 'Needs work' }
const TEAM_TEXT: Record<Tone, string> = { strong: 'Above average', middle: 'Average', low: 'Below average' }

const formatValue = (skill: Skill, v: number): string =>
  isPassing(skill) ? formatGrade(v) : skill === 'short-court' ? formatPercent(v) : formatEfficiency(v)

/** Ranks everyone in one skill against the team. Every screen uses this, so a rank never differs between them. */
export function buildBoard(skill: Skill, { chosen, history, players, settings }: BoardData): Board {
  const photos = new Map(players.map((p) => [p.id, p.photo]))
  let average: number | null
  let raw: Pick<Entry, 'playerId' | 'label' | 'jersey' | 'value' | 'n'>[]
  const tones = new Map<string, Tone>()
  const target = isPassing(skill) ? settings.targets[skill] : undefined
  if (isPassing(skill)) {
    average = scoreSessions(chosen, { serveType: skill }).meanGrade
    raw = passerRows(chosen).flatMap((r) => {
      const m = r[skill]
      if (m.meanGrade === null) return []
      const s = standing(m, target, settings.minReps)
      if (s === 'strong' || s === 'middle' || s === 'low') tones.set(r.playerId, s)
      return [{ playerId: r.playerId, label: r.label, jersey: r.jersey, value: m.meanGrade, n: m.reps }]
    })
  } else {
    const rows = statRows(history, players, skill)
    // Every game has a winner and a loser, so the fair middle is an even record.
    average = rows.length === 0 ? null : skill === 'short-court' ? 0.5 : efficiency(teamRow(rows).all)
    raw = rows.flatMap((r) => {
      const value = headline(skill, r.all)
      return value === null ? [] : [{ playerId: r.playerId, label: r.label, jersey: r.jersey, value, n: r.all.total }]
    })
  }
  // Everyone plays only a few short court games, so nobody is held back there.
  const enough = (n: number) => skill === 'short-court' || n >= settings.minReps
  const middle = average ?? 0
  const counted = raw.some((r) => enough(r.n)) ? raw.filter((r) => enough(r.n)) : raw
  const furthest = Math.max(1e-9, ...counted.map((r) => Math.abs(r.value - middle)))
  const sorted = raw.sort((a, b) => Number(enough(b.n)) - Number(enough(a.n)) || b.value - a.value || b.n - a.n || a.label.localeCompare(b.label))
  const entries = sorted.map((r): Entry => {
    const gap = r.value - middle
    const tone: Tone | null = !enough(r.n) ? null
      : target ? tones.get(r.playerId)! : Math.abs(gap) < 1e-9 ? 'middle' : gap > 0 ? 'strong' : 'low'
    return {
      ...r, photo: photos.get(r.playerId), text: formatValue(skill, r.value), tone,
      toneText: tone ? (target ? TARGET_TEXT : TEAM_TEXT)[tone] : 'Limited evidence',
      rank: enough(r.n) ? 1 + sorted.filter((o) => enough(o.n) && o.value > r.value + 1e-9).length : null,
      offset: Math.max(-1, Math.min(1, gap / furthest)),
    }
  })
  return {
    skill, hasTarget: target !== undefined, unit: skillInfo(skill).unit, average, averageText: average === null ? '–' : formatValue(skill, average),
    entries, ranked: entries.filter((e) => e.rank !== null), bench: entries.filter((e) => e.rank === null), minReps: settings.minReps,
  }
}

export function ordinal(n: number): string {
  const tail = n % 100
  return `${n}${tail > 10 && tail < 14 ? 'th' : (['th', 'st', 'nd', 'rd'][n % 10] ?? 'th')}`
}

/** Places players across the court by their distance from average, and moves them up or down so nobody overlaps. */
export function placeOnCourt(ranked: readonly Entry[], width: number): { entry: Entry; x: number; lane: number }[] {
  const reach = 50 - width / 2 - 1
  const taken = new Map<number, number[]>()
  return ranked.map((entry) => {
    const x = 50 + entry.offset * reach
    let lane = 0
    // 0, 1, −1, 2, −2… keeps the crowd centred on the court.
    for (let i = 1; taken.get(lane)?.some((other) => Math.abs(other - x) < width); i++) lane = i % 2 ? (i + 1) / 2 : -i / 2
    taken.set(lane, [...(taken.get(lane) ?? []), x])
    return { entry, x, lane }
  })
}

/** A practice is short, so far fewer reps count there than across a season. */
export const PRACTICE_MIN_REPS = 5

export interface Duel { skill: Skill; a: Entry | null; b: Entry | null; best: number; worst: number; winner: 'a' | 'b' | null }
/** Two players in every skill either has played. Nobody wins a skill without enough reps on both sides. */
export function compareTwo(boards: readonly Board[], a: string, b: string): Duel[] {
  return boards.flatMap((board) => {
    const find = (id: string) => board.entries.find((e) => e.playerId === id) ?? null
    const [x, y] = [find(a), find(b)]
    if (!x && !y) return []
    const values = board.entries.map((e) => e.value)
    const fair = x?.rank != null && y?.rank != null && Math.abs(x.value - y.value) > 1e-9
    return [{ skill: board.skill, a: x, b: y, best: Math.max(...values), worst: Math.min(...values), winner: fair ? (x.value > y.value ? 'a' : 'b') : null }]
  })
}
