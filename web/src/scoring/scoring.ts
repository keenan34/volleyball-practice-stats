// Pure passing calculations. No React, storage or rounding of stored values.

export const GRADES = [0, 1, 2, 3] as const
export type Grade = (typeof GRADES)[number]
export const SERVE_TYPES = ['float', 'topspin'] as const
export type ServeType = (typeof SERVE_TYPES)[number]

export interface GradeCounts {
  n0: number
  n1: number
  n2: number
  n3: number
}

export interface PassingMetrics extends GradeCounts {
  reps: number
  /** null means there are no reps, which is different from a score of zero. */
  meanGrade: number | null
  zeroRate: number | null
  grade2PlusRate: number | null
}

export interface ScorableRep {
  playerId: string
  serveType: ServeType
  grade: Grade
  voidedAt: string | null
}

export const isGrade = (value: unknown): value is Grade =>
  typeof value === 'number' && (GRADES as readonly number[]).includes(value)

export const isServeType = (value: unknown): value is ServeType =>
  typeof value === 'string' && (SERVE_TYPES as readonly string[]).includes(value)

/** Counts active reps. Throws on an unknown grade so it can never pass as zero. */
export function countGrades(reps: readonly ScorableRep[]): GradeCounts {
  const counts: GradeCounts = { n0: 0, n1: 0, n2: 0, n3: 0 }
  for (const rep of reps) {
    if (rep.voidedAt !== null) continue
    if (!isGrade(rep.grade)) throw new Error(`Invalid grade: ${String(rep.grade)}`)
    counts[`n${rep.grade}`] += 1
  }
  return counts
}

export function metrics(counts: GradeCounts): PassingMetrics {
  const { n0, n1, n2, n3 } = counts
  const reps = n0 + n1 + n2 + n3
  if (reps === 0) {
    return { ...counts, reps, meanGrade: null, zeroRate: null, grade2PlusRate: null }
  }
  return {
    ...counts,
    reps,
    meanGrade: (n1 + 2 * n2 + 3 * n3) / reps,
    zeroRate: n0 / reps,
    grade2PlusRate: (n2 + n3) / reps,
  }
}

export function scoreReps(
  reps: readonly ScorableRep[],
  filter: { playerId?: string; serveType?: ServeType } = {},
): PassingMetrics {
  return metrics(
    countGrades(
      reps.filter(
        (r) =>
          (filter.playerId === undefined || r.playerId === filter.playerId) &&
          (filter.serveType === undefined || r.serveType === filter.serveType),
      ),
    ),
  )
}

/** Float mean minus topspin mean. Unavailable when either serve type has no reps. */
export function floatTopspinDifference(
  float: PassingMetrics,
  topspin: PassingMetrics,
): number | null {
  if (float.meanGrade === null || topspin.meanGrade === null) return null
  return float.meanGrade - topspin.meanGrade
}

export const formatGrade = (value: number | null): string =>
  value === null ? 'No reps' : value.toFixed(2)

export const formatRate = (value: number | null): string =>
  value === null ? 'No reps' : `${(value * 100).toFixed(1)}%`

export const SERVE_LABEL: Record<ServeType, string> = { float: 'Float', topspin: 'Topspin' }
