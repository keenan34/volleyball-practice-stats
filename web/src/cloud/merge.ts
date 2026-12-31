import type { SetNamesData } from '../scouting/setNames'
import type { Change, Drill, Reception } from '../storage/types'
import type { HistoryData, LineupData, PracticeData, RosterData } from './types'

/** Field order does not matter: the server returns fields in its own order. */
export function same(a: unknown, b: unknown): boolean {
  if (a === b) return true
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return false
  if (Array.isArray(a) !== Array.isArray(b)) return false
  const x = a as Record<string, unknown>
  const y = b as Record<string, unknown>
  const keys = new Set([...Object.keys(x), ...Object.keys(y)])
  return [...keys].every((k) => same(x[k], y[k]))
}

/** Takes whichever side changed. If both did, `both` decides. */
function pick<T>(base: T | undefined, mine: T | undefined, theirs: T | undefined, both: (mine: T, theirs: T) => T): T | undefined {
  if (same(mine, base)) return theirs
  if (same(theirs, base)) return mine
  if (mine === undefined || theirs === undefined) return mine ?? theirs // An edit beats a removal.
  return both(mine, theirs)
}

function rows<T extends { id: string }>(
  base: readonly T[] | undefined, mine: readonly T[], theirs: readonly T[], both: (mine: T, theirs: T) => T = (m) => m,
): T[] {
  const [b, m, t] = [base ?? [], mine, theirs].map((list) => new Map(list.map((x) => [x.id, x])))
  return [...new Set([...t!.keys(), ...m!.keys()])].flatMap((id) => pick(b!.get(id), m!.get(id), t!.get(id), both) ?? [])
}

const lastEdit = (rep: Reception, changes: readonly Change[]) =>
  changes.filter((c) => c.receptionId === rep.id).reduce((max, c) => (c.changedAt > max ? c.changedAt : max), '')

/** Passers added on either device are kept. Losing one would leave their reps without an owner. */
function bothDrills(base: Drill | undefined, mine: Drill, theirs: Drill): Drill {
  const keyed = (d?: Drill) => (d?.lineup ?? []).map((e) => ({ id: e.playerId, e }))
  // Sides swapped, so this device's order comes first.
  return { ...mine, lineup: rows(keyed(base), keyed(theirs), keyed(mine), (_, m) => m).map((x) => x.e) }
}

/**
 * Combines two devices' work on one practice. Reps from both are kept. If both edited the same
 * rep, the later edit wins, and the log keeps both.
 */
export function mergePractice(base: PracticeData | null, mine: PracticeData, theirs: PracticeData): PracticeData {
  const receptions = rows(base?.receptions, mine.receptions, theirs.receptions, (m, t) => {
    const later = lastEdit(m, mine.changes) >= lastEdit(t, theirs.changes) ? m : t
    // Above both, so an edit based on either copy is recognised as out of date.
    return { ...later, revision: Math.max(m.revision, t.revision) + 1 }
  })
  // Two devices may both have used the same position in a drill. Later reps move to the end.
  const byDrill = new Map<string, Reception[]>()
  for (const r of receptions) byDrill.set(r.drillId, [...(byDrill.get(r.drillId) ?? []), r])
  const placed = [...byDrill.values()].flatMap((list) => {
    list.sort((a, b) => a.sequence - b.sequence || a.capturedAt.localeCompare(b.capturedAt) || a.id.localeCompare(b.id))
    let next = Math.max(...list.map((r) => r.sequence)) + 1
    const used = new Set<number>()
    return list.map((r) => {
      const sequence = used.has(r.sequence) ? next++ : r.sequence
      used.add(sequence)
      return sequence === r.sequence ? r : { ...r, sequence }
    })
  })
  return {
    practice: pick(base?.practice, mine.practice, theirs.practice, (m) => m)!,
    drills: rows(base?.drills, mine.drills, theirs.drills, (m, t) => bothDrills(base?.drills.find((d) => d.id === m.id), m, t)),
    receptions: placed,
    changes: rows(base?.changes, mine.changes, theirs.changes),
  }
}

export const mergeRoster = (base: RosterData | null, mine: RosterData, theirs: RosterData): RosterData => ({
  team: pick(base?.team, mine.team, theirs.team, (m) => m)!,
  players: rows(base?.players, mine.players, theirs.players),
})

/** Two coaches can work on different lineups or players at once. For the same one, the later edit wins. */
export const mergeLineups = (base: LineupData | null, mine: LineupData, theirs: LineupData): LineupData => ({
  lineups: rows(base?.lineups, mine.lineups, theirs.lineups, (m, t) => (m.updatedAt >= t.updatedAt ? m : t)),
  availability: rows(base?.availability, mine.availability, theirs.availability, (m, t) => (m.since >= t.since ? m : t)),
})

/** For the same set call, the later name wins. */
export const mergeSetNames = (base: SetNamesData | null, mine: SetNamesData, theirs: SetNamesData): SetNamesData => ({
  names: rows(base?.names, mine.names, theirs.names, (m, t) => (m.updatedAt >= t.updatedAt ? m : t)),
})

/** An import is replaced whole, so the two are never mixed and counted twice. */
export const mergeHistory = (base: HistoryData | null, mine: HistoryData, theirs: HistoryData): HistoryData =>
  pick(base ?? undefined, mine, theirs, (m) => m)!
