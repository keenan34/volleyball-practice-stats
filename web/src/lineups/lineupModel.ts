import type { Skill } from '../reports/board'
import type { PlayerView, ReportModel } from '../reports/reportModel'
import type { AvailabilityStatus, LineupSystem, Spot, Spots } from '../storage/types'
import { hittersIn, isOptional, ORDER, RECEIVERS, ROLE_NAME, rolesOf, serverIn, SPOTS, spotsOf, type Role } from './rotation'

export type Measure = 'serving' | 'receive' | 'hitting'
export type Goal = Measure | 'balanced'
export const GOALS: { goal: Goal; label: string }[] = [
  { goal: 'serving', label: 'Serving' }, { goal: 'receive', label: 'Serve receive' }, { goal: 'hitting', label: 'Hitting' }, { goal: 'balanced', label: 'Balanced' },
]
export const MEASURES: Measure[] = ['serving', 'receive', 'hitting']
type Rated = 'serving' | 'attacking' | 'float' | 'topspin'
const RATED: Rated[] = ['serving', 'attacking', 'float', 'topspin']

export interface Rating {
  /** Pulled toward the team average until there are enough reps, so two lucky swings never win a spot. */
  value: number
  evidence: 'missing' | 'limited' | 'qualified'
}
export interface Candidate {
  player: PlayerView
  roles: Role[]
  status: AvailabilityStatus | null
  ratings: Record<Rated, Rating>
}
export interface LineupModel {
  candidates: Map<string, Candidate>
  /** False for a skill nobody has numbers in. */
  known: Record<Rated, boolean>
  /** Lowest and highest rating, to put a server and hitters on one scale. */
  span: Record<Rated, [number, number]>
}

export const steady = (value: number, reps: number, average: number, minReps: number): number =>
  (value * reps + average * minReps) / (reps + minReps)

export function buildLineupModel(report: ReportModel, status: ReadonlyMap<string, AvailabilityStatus>): LineupModel {
  const average = (s: Rated) => report.boards[s as Skill].average
  const candidates = new Map(report.roster.filter((p) => p.active).map((player): [string, Candidate] => [player.id, {
    player, roles: rolesOf(player.position), status: status.get(player.id) ?? null,
    ratings: Object.fromEntries(RATED.map((s): [Rated, Rating] => {
      const { entry, evidence } = player.metrics[s]
      const team = average(s) ?? 0
      return [s, { value: entry ? steady(entry.value, entry.n, team, report.boards[s].minReps) : team, evidence }]
    })) as Record<Rated, Rating>,
  }]))
  const per = <T>(f: (s: Rated) => T) => Object.fromEntries(RATED.map((s) => [s, f(s)])) as Record<Rated, T>
  return {
    candidates, known: per((s) => average(s) !== null),
    span: per((s) => { const v = [...candidates.values()].map((c) => c.ratings[s].value); return v.length ? [Math.min(...v), Math.max(...v)] : [0, 0] }),
  }
}

export interface RotationScore { server: Spot; hitters: Spot[]; serve: number | null; hit: number | null; /** 0 to 1, the server and the hitters counted equally. */ strength: number | null }
export interface Scores {
  serving: number | null
  hitting: number | null
  receive: number | null
  float: number | null
  topspin: number | null
  rotations: RotationScore[]
  /** Which rotation is weakest, or null until the lineup is full. */
  weakest: number | null
}

/** Averages, or null if anything is missing: half a lineup has no fair score. */
const mean = (values: (number | null)[]): number | null =>
  values.length > 0 && values.every((v) => v !== null) ? values.reduce<number>((a, b) => a + b!, 0) / values.length : null

export function scoreLineup(m: LineupModel, system: LineupSystem, spots: Spots): Scores {
  const rate = (spot: Spot, s: Rated) => (m.known[s] ? m.candidates.get(spots[spot] ?? '')?.ratings[s].value ?? null : null)
  const place = (s: Rated, v: number) => { const [low, high] = m.span[s]; return high > low ? (v - low) / (high - low) : 0.5 }
  const rotations = ORDER[system].map((_, r): RotationScore => {
    const server = serverIn(system, r)
    const hitters = hittersIn(system, spots, r)
    const serve = rate(server, 'serving')
    const hit = mean(hitters.map((h) => rate(h, 'attacking')))
    return { server, hitters, serve, hit, strength: serve === null || hit === null ? null : (place('serving', serve) + place('attacking', hit)) / 2 }
  })
  const float = mean(RECEIVERS.map((s) => rate(s, 'float')))
  const topspin = mean(RECEIVERS.map((s) => rate(s, 'topspin')))
  const strengths = rotations.map((r) => r.strength)
  return {
    serving: mean(rotations.map((r) => r.serve)), hitting: mean(rotations.map((r) => r.hit)),
    float, topspin, receive: mean([float, topspin]), rotations,
    weakest: strengths.every((s) => s !== null) ? strengths.indexOf(Math.min(...(strengths as number[]))) : null,
  }
}

const pairs = <T>(list: readonly T[]): [T, T][] => list.flatMap((a, i) => list.slice(i + 1).map((b): [T, T] => [a, b]))

/** Every group of available players who fit their positions, each in its best order. */
function* groups(system: LineupSystem, fit: Record<Role, string[]>): Generator<Spots[]> {
  const setters = system === '5-1' ? fit.S.map((s) => [s]) : pairs(fit.S)
  const opposites: (readonly string[])[] = system === '5-1' ? fit.OPP.map((o) => [o]) : fit.OPP.length >= 2 ? pairs(fit.OPP) : [[]]
  for (const s of setters) for (const o of opposites) for (const h of pairs(fit.OH)) for (const b of pairs(fit.MB)) for (const l of fit.L) {
    const all = [...s, ...o, ...h, ...b, l]
    if (new Set(all).size !== all.length) continue
    // Setters stay put: moving them only starts the same circle somewhere else.
    const orders: Spots[] = []
    for (const [h1, h2] of [h, [h[1], h[0]] as const]) for (const [b1, b2] of [b, [b[1], b[0]] as const]) {
      for (const [o1, o2] of o.length === 2 ? [o, [o[1], o[0]]] : [o]) {
        orders.push({ S1: s[0], ...(s[1] && { S2: s[1] }), OH1: h1, OH2: h2, MB1: b1, MB2: b2, ...(o1 && { O1: o1 }), ...(o2 && { O2: o2 }), L: l })
      }
    }
    yield orders
  }
}

export interface Search {
  best: Record<Goal, Spots> | null
  /** The lowest and highest any available lineup reaches. */
  range: Record<Measure, [number, number]> | null
  /** Said when there are not enough players for a lineup. */
  problem: string | null
}

const canPlay = (c: Candidate, limited: boolean) => c.status === null || (limited && c.status === 'limited')

export function searchLineups(m: LineupModel, system: LineupSystem, limited = false): Search {
  const fit = { S: [], OH: [], MB: [], OPP: [], L: [] } as Record<Role, string[]>
  for (const c of m.candidates.values()) if (canPlay(c, limited)) for (const r of c.roles) fit[r].push(c.player.id)
  const need: [Role, number][] = [['S', system === '5-1' ? 1 : 2], ['OH', 2], ['MB', 2], ...(system === '5-1' ? [['OPP', 1] as [Role, number]] : []), ['L', 1]]
  const short = need.filter(([r, n]) => fit[r].length < n)
  if (short.length > 0) {
    return { best: null, range: null, problem: `Not enough available players: ${short.map(([r, n]) => `${fit[r].length} of ${n} ${ROLE_NAME[r][n === 1 ? 0 : 1]}`).join(', ')}.` }
  }
  if (!m.known.serving || !m.known.attacking || !m.known.float || !m.known.topspin) {
    return { best: null, range: null, problem: 'Suggestions need passing, attack and serve numbers for the team.' }
  }
  const found: { spots: Spots; values: Record<Measure, number>; weakest: number }[] = []
  for (const orders of groups(system, fit)) {
    let top: (typeof found)[number] | null = null
    for (const spots of orders) {
      const s = scoreLineup(m, system, spots)
      const weakest = s.rotations[s.weakest!]!.strength!
      if (!top || weakest > top.weakest + 1e-12) top = { spots, weakest, values: { serving: s.serving!, receive: s.receive!, hitting: s.hitting! } }
    }
    found.push(top!)
  }
  if (found.length === 0) return { best: null, range: null, problem: 'Too many players share the same positions to fill every spot.' }
  const range = Object.fromEntries(MEASURES.map((k) => {
    let [low, high] = [Infinity, -Infinity]
    for (const f of found) { low = Math.min(low, f.values[k]); high = Math.max(high, f.values[k]) }
    return [k, [low, high]]
  })) as Record<Measure, [number, number]>
  const rank = (goal: Goal) => (f: (typeof found)[number]): number[] => {
    const all = balanced(f.values, range)!
    return goal === 'balanced' ? [all, f.weakest] : [f.values[goal], all, f.weakest]
  }
  const pick = (goal: Goal): Spots => {
    const key = rank(goal)
    let [best, bestKey] = [found[0]!, key(found[0]!)]
    for (const f of found) {
      const k = key(f)
      const i = k.findIndex((v, n) => Math.abs(v - bestKey[n]!) > 1e-9)
      if (i >= 0 && k[i]! > bestKey[i]!) [best, bestKey] = [f, k]
    }
    return best.spots
  }
  return { best: Object.fromEntries(GOALS.map(({ goal }) => [goal, pick(goal)])) as Record<Goal, Spots>, range, problem: null }
}

/** 100 is the best any available lineup reaches, and 0 the lowest. */
export const outOf100 = (value: number | null, range: [number, number] | undefined): number | null =>
  value === null || !range ? null : range[1] - range[0] < 1e-9 ? 100 : Math.max(0, Math.min(100, (100 * (value - range[0])) / (range[1] - range[0])))
export const balanced = (values: Record<Measure, number | null>, range: Search['range']): number | null =>
  range && mean(MEASURES.map((k) => outOf100(values[k], range[k])))

export interface Choice { candidate: Candidate; fits: boolean; /** Where they already are in this lineup. */ at: Spot | null; score: number | null }
/** Everyone who could take a spot: people who play it first, then whoever makes the lineup best. */
export function choicesFor(m: LineupModel, system: LineupSystem, spots: Spots, spot: Spot, range: Search['range']): Choice[] {
  const { role } = SPOTS[spot]
  const tier = (c: Choice) => (c.candidate.status === 'out' ? 4 : 0) + (c.fits ? 0 : 2) + (c.candidate.status === 'limited' ? 1 : 0)
  return [...m.candidates.values()].map((candidate): Choice => {
    const { id } = candidate.player
    return {
      candidate, fits: candidate.roles.includes(role), at: spotsOf(system).find((s) => spots[s] === id) ?? null,
      score: balanced(scoreLineup(m, system, { ...spots, [spot]: id }), range),
    }
  }).sort((a, b) => tier(a) - tier(b) || (b.score ?? -1) - (a.score ?? -1) || rateFor(b.candidate, role) - rateFor(a.candidate, role))
}
/** The one number that matters most for a role, for sorting only. */
const rateFor = (c: Candidate, role: Role): number =>
  role === 'L' ? c.ratings.float.value + c.ratings.topspin.value : c.ratings[role === 'S' ? 'serving' : 'attacking'].value

export const replacements = (m: LineupModel, system: LineupSystem, spots: Spots, spot: Spot, range: Search['range']): Candidate[] =>
  choicesFor(m, system, spots, spot, range).filter((c) => c.fits && c.at === null && c.candidate.status === null).slice(0, 3).map((c) => c.candidate)

/** Spots whose player cannot play: marked out, or no longer on the active roster. */
export const unavailable = (m: LineupModel, system: LineupSystem, spots: Spots): Spot[] =>
  spotsOf(system).filter((s) => spots[s] && (m.candidates.get(spots[s]!)?.status ?? (m.candidates.has(spots[s]!) ? null : 'out')) === 'out')

export const missingSpots = (system: LineupSystem, spots: Spots): Spot[] => spotsOf(system).filter((s) => !spots[s] && !isOptional(system, s))

/** Players whose number in a score is only a stand-in: the team average, because nothing was recorded. */
export function assumed(m: LineupModel, system: LineupSystem, spots: Spots): { label: string; names: string[] }[] {
  const servers = ORDER[system]
  const hitters = [...new Set(servers.flatMap((_, r) => hittersIn(system, spots, r)))]
  const names = (list: readonly Spot[], skills: Rated[]) =>
    list.flatMap((s) => { const c = m.candidates.get(spots[s] ?? ''); return c && skills.some((k) => m.known[k] && c.ratings[k].evidence === 'missing') ? [c.player.name] : [] })
  return [{ label: 'serve', names: names(servers, ['serving']) }, { label: 'attack', names: names(hitters, ['attacking']) }, { label: 'passing', names: names(RECEIVERS, ['float', 'topspin']) }]
    .filter((x) => x.names.length > 0)
}

/** Puts a player in a spot. If they were already somewhere else, the two trade places. */
export function place(spots: Spots, spot: Spot, id: string | null): Spots {
  const next: Spots = { ...spots }
  const from = id === null ? undefined : (Object.keys(next) as Spot[]).find((s) => next[s] === id)
  const out = next[spot]
  if (from && from !== spot) { if (out) next[from] = out; else delete next[from] }
  if (id === null) delete next[spot]
  else next[spot] = id
  return next
}
