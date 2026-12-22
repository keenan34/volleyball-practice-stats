import { scoreReps, SERVE_TYPES, type ServeType } from '../scoring/scoring'
import type { Practice, PracticeBundle } from '../storage/types'
import { csvField, csvFile, fileStamp, plainText } from './repCsv'

export const SUMMARY_COLUMNS = [
  'practice_id', 'local_date', 'drill_id', 'drill_name', 'player_id', 'player_label', 'serve_type',
  'n0', 'n1', 'n2', 'n3', 'reps', 'mean_grade', 'zero_rate', 'grade_2_plus_rate',
] as const

/** One row per drill, player and serve type. Rates are fractions, and blank without reps. */
export function summaryCsv(bundles: readonly PracticeBundle[], only: ServeType | null = null): string {
  const rows: string[] = [SUMMARY_COLUMNS.join(',')]
  for (const { practice, drills, receptions } of bundles) {
    for (const drill of drills) {
      const reps = receptions.filter((r) => r.drillId === drill.id)
      for (const { playerId, label } of drill.lineup) {
        for (const serveType of SERVE_TYPES) {
          if (only && serveType !== only) continue
          const m = scoreReps(reps, { playerId, serveType })
          rows.push(
            [
              practice.id, practice.localDate, drill.id, plainText(drill.name), playerId, plainText(label), serveType,
              m.n0, m.n1, m.n2, m.n3, m.reps, m.meanGrade ?? '', m.zeroRate ?? '', m.grade2PlusRate ?? '',
            ].map(csvField).join(','),
          )
        }
      }
    }
  }
  return csvFile(rows)
}

export const summaryFilename = (practice: Practice | null, now = new Date()): string =>
  `passing-summary_${practice ? `${practice.localDate}_${practice.id}` : 'report'}_${fileStamp(now)}.csv`
