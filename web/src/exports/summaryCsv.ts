import { scoreSessions, type Session } from '../reports/passing'
import { scoreReps, SERVE_TYPES, type PassingMetrics, type ServeType } from '../scoring/scoring'
import type { Practice, PracticeBundle } from '../storage/types'
import { csvField, csvFile, fileStamp, plainText } from './repCsv'

export const SUMMARY_COLUMNS = [
  'practice_id', 'local_date', 'drill_id', 'drill_name', 'player_id', 'player_label', 'serve_type',
  'n0', 'n1', 'n2', 'n3', 'reps', 'mean_grade', 'zero_rate', 'grade_2_plus_rate',
] as const

const cells = (m: PassingMetrics) => [
  m.n0, m.n1, m.n2, m.n3, m.reps, m.meanGrade ?? '', m.zeroRate ?? '', m.grade2PlusRate ?? '',
]

function practiceRows(bundles: readonly PracticeBundle[], only: ServeType | null): string[] {
  const rows: string[] = []
  for (const { practice, drills, receptions } of bundles) {
    for (const drill of drills) {
      const reps = receptions.filter((r) => r.drillId === drill.id)
      for (const { playerId, label, active } of drill.lineup) {
        if (!active && !reps.some((r) => r.playerId === playerId)) continue
        for (const serveType of SERVE_TYPES) {
          if (only && serveType !== only) continue
          const m = scoreReps(reps, { playerId, serveType })
          rows.push(
            [
              practice.id, practice.localDate, drill.id, plainText(drill.name), playerId, plainText(label), serveType,
              ...cells(m),
            ].map(csvField).join(','),
          )
        }
      }
    }
  }
  return rows
}

/** One row per drill, player and serve type. Rates are fractions, and blank without reps. */
export const summaryCsv = (bundles: readonly PracticeBundle[]): string =>
  csvFile([SUMMARY_COLUMNS.join(','), ...practiceRows(bundles, null)])

/** The same rows for a report. Excel history has no drill, and may have no date. */
export function reportCsv(
  sessions: readonly Session[],
  bundles: readonly PracticeBundle[],
  only: ServeType | null,
): string {
  const ids = new Set(sessions.map((s) => s.id))
  const rows = practiceRows(bundles.filter((b) => ids.has(b.practice.id)), only)
  for (const s of sessions.filter((x) => x.source === 'excel')) {
    for (const [playerId, { label }] of s.passers) {
      for (const serveType of SERVE_TYPES) {
        const m = scoreSessions([s], { playerId, serveType })
        if (m.reps === 0 || (only && serveType !== only)) continue
        rows.push([s.id, s.localDate ?? '', '', s.title, playerId, plainText(label), serveType, ...cells(m)].map(csvField).join(','))
      }
    }
  }
  return csvFile([SUMMARY_COLUMNS.join(','), ...rows])
}

export const summaryFilename = (practice: Practice | null, now = new Date()): string =>
  `passing-summary_${practice ? `${practice.localDate}_${practice.id}` : 'report'}_${fileStamp(now)}.csv`
