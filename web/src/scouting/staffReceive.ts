import { metrics, type GradeCounts, type PassingMetrics } from '../scoring/scoring'
import type { StaffReceiveEntry } from './types'

export const EMPTY_GRADES = (): GradeCounts => ({ n0: 0, n1: 0, n2: 0, n3: 0 })

export const countSum = (c: GradeCounts | undefined): number =>
  c ? c.n0 + c.n1 + c.n2 + c.n3 : 0

export const addGrades = (a: GradeCounts | undefined, b: GradeCounts | undefined): GradeCounts => ({
  n0: (a?.n0 ?? 0) + (b?.n0 ?? 0),
  n1: (a?.n1 ?? 0) + (b?.n1 ?? 0),
  n2: (a?.n2 ?? 0) + (b?.n2 ?? 0),
  n3: (a?.n3 ?? 0) + (b?.n3 ?? 0),
})

export function isGradeCounts(v: unknown): v is GradeCounts {
  if (typeof v !== 'object' || v === null) return false
  const c = v as Record<string, unknown>
  return ['n0', 'n1', 'n2', 'n3'].every((k) => Number.isInteger(c[k]) && (c[k] as number) >= 0)
}

export function isStaffReceiveEntry(v: unknown): v is StaffReceiveEntry {
  if (typeof v !== 'object' || v === null) return false
  const e = v as Record<string, unknown>
  return (
    typeof e.id === 'string' &&
    e.id.length > 0 &&
    typeof e.jersey === 'string' &&
    typeof e.name === 'string' &&
    e.name.trim().length > 0 &&
    typeof e.updatedAt === 'string' &&
    !Number.isNaN(Date.parse(e.updatedAt)) &&
    (e.all === undefined || isGradeCounts(e.all)) &&
    (e.float === undefined || isGradeCounts(e.float)) &&
    (e.topspin === undefined || isGradeCounts(e.topspin))
  )
}

export const isStaffReceiveList = (v: unknown): v is StaffReceiveEntry[] =>
  Array.isArray(v) && v.length <= 100 && v.every(isStaffReceiveEntry)

export interface StaffReceiveSummary {
  total: PassingMetrics
  float: PassingMetrics | null
  topspin: PassingMetrics | null
  split: boolean
}

/** Computes 0–3 passing metrics for one staff-charted opponent passer. */
export function summarizeStaffReceive(entry: StaffReceiveEntry): StaffReceiveSummary {
  const hasSplit = countSum(entry.float) > 0 || countSum(entry.topspin) > 0
  if (hasSplit) {
    const f = metrics(entry.float ?? EMPTY_GRADES())
    const t = metrics(entry.topspin ?? EMPTY_GRADES())
    const combined = addGrades(addGrades(entry.float, entry.topspin), entry.all)
    return {
      total: metrics(combined),
      float: f.reps > 0 ? f : null,
      topspin: t.reps > 0 ? t : null,
      split: true,
    }
  }
  return {
    total: metrics(entry.all ?? EMPTY_GRADES()),
    float: null,
    topspin: null,
    split: false,
  }
}

export const hasStaffReps = (entry: StaffReceiveEntry): boolean =>
  countSum(entry.all) + countSum(entry.float) + countSum(entry.topspin) > 0

/** Merges staff-charted receive entries from two devices, keeping the newer edit per player. */
export function mergeStaffReceive(
  base: readonly StaffReceiveEntry[] | undefined,
  mine: readonly StaffReceiveEntry[] | undefined,
  theirs: readonly StaffReceiveEntry[] | undefined,
): StaffReceiveEntry[] | undefined {
  if (!mine?.length && !theirs?.length) return undefined
  const byId = (list: readonly StaffReceiveEntry[] | undefined) => new Map((list ?? []).map((e) => [e.id, e]))
  const [b, m, t] = [byId(base), byId(mine), byId(theirs)]
  const out: StaffReceiveEntry[] = []
  for (const id of new Set([...t.keys(), ...m.keys()])) {
    const [me, them, was] = [m.get(id), t.get(id), b.get(id)]
    if (me && them) out.push(me.updatedAt >= them.updatedAt ? me : them)
    else if (me && (!was || me.updatedAt > was.updatedAt)) out.push(me)
    else if (them && (!was || them.updatedAt > was.updatedAt)) out.push(them)
  }
  return out.length > 0 ? out : undefined
}
