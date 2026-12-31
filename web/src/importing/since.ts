import { repKey } from '../storage/repKey'
import type { HistoricalCount, HistoricalRep, HistoricalStat, History, HistoryInput } from '../storage/types'

type Count = HistoryInput['counts'][number]
type Stat = HistoryInput['stats'][number]

const GRADE_FIELDS = ['n0', 'n1', 'n2', 'n3'] as const
const TALLY_FIELDS = ['good', 'bad', 'total'] as const
const countKey = (c: Count) => `${c.playerId}/${c.serveType}`
const statKey = (s: Stat) => `${s.playerId}/${s.kind}/${s.context}`

export interface Since {
  history: HistoryInput
  /** Players with a total that went down, so what is new cannot be told apart. Those totals are kept whole, with no date. */
  unsplit: string[]
}

/**
 * The workbook holds running totals. Rows already stored under other dates stay there, and only the
 * rest goes on `date`. Importing the same date again replaces that date, so nothing is counted twice.
 * Rows from deleted practices are still in the workbook, so they are taken off and not stored.
 */
function split<F extends string, T extends { playerId: string; localDate?: string | null } & Record<F, number>>(
  now: readonly T[], before: readonly T[], removed: readonly T[], date: string | null, key: (row: T) => string, fields: readonly F[], possible: (row: T) => boolean, unsplit: Set<string>,
): T[] {
  return now.flatMap((row) => {
    const kept = before.filter((b) => key(b) === key(row) && (b.localDate ?? null) !== date)
    const gone = removed.filter((b) => key(b) === key(row))
    const rest: T = { ...row, localDate: date }
    for (const f of fields) rest[f] = (row[f] - [...kept, ...gone].reduce((n, b) => n + b[f], 0)) as T[F]
    if (fields.some((f) => rest[f] < 0) || !possible(rest)) {
      unsplit.add(row.playerId)
      return [{ ...row, localDate: null }]
    }
    return fields.some((f) => rest[f] > 0) ? [...kept, rest] : kept
  })
}

/** `next` must be built without a date. */
export function addSince(next: HistoryInput, before: History, date: string | null): Since {
  const unsplit = new Set<string>()
  const removed = before.batch.removed ?? { reps: [], counts: [], stats: [] }
  const deleted = new Set(removed.reps)
  const known = new Map(before.reps.map((r: HistoricalRep) => [repKey(r), r.localDate]))
  return {
    history: {
      ...next,
      reps: next.reps.filter((r) => !deleted.has(repKey(r))).map((r) => (r.localDate ? r : { ...r, localDate: known.has(repKey(r)) ? known.get(repKey(r))! : date })),
      counts: split<(typeof GRADE_FIELDS)[number], Count>(next.counts, before.counts.map(({ id: _, batchId: __, ...c }: HistoricalCount) => c), removed.counts, date, countKey, GRADE_FIELDS, () => true, unsplit),
      stats: split<(typeof TALLY_FIELDS)[number], Stat>(next.stats, before.stats.map(({ id: _, batchId: __, ...s }: HistoricalStat) => s), removed.stats, date, statKey, TALLY_FIELDS, (s) => s.good + s.bad <= s.total, unsplit),
    },
    unsplit: [...unsplit],
  }
}
