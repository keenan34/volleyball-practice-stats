import type { PracticeBundle } from '../storage/types'

export const REP_COLUMNS = [
  'practice_id', 'local_date', 'drill_id', 'drill_name', 'player_id', 'player_label',
  'serve_type', 'grade', 'sequence', 'captured_at_utc', 'rep_id',
] as const

const BOM = '\uFEFF'

/** Joins finished rows into a file that Excel opens with accents intact. */
export const csvFile = (rows: string[]): string => BOM + rows.join('\r\n') + '\r\n'

export const fileStamp = (now: Date): string => now.toISOString().replace(/[-:]/g, '').replace('.', '')

/** Stops a spreadsheet from running a user-entered label as a formula. */
export const plainText = (value: string): string =>
  /^\s*[=+\-@\t\r]/.test(value) ? `'${value}` : value

export const csvField = (value: string | number): string => {
  const text = String(value)
  return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text
}

export function repCsv({ practice, drills, receptions }: PracticeBundle): string {
  const rows: string[] = [REP_COLUMNS.join(',')]
  for (const drill of drills) {
    const labels = new Map(drill.lineup.map((e) => [e.playerId, e.label]))
    const active = receptions
      .filter((r) => r.drillId === drill.id && r.voidedAt === null)
      .sort((a, b) => a.sequence - b.sequence)
    for (const r of active) {
      const label = labels.get(r.playerId)
      if (label === undefined) throw new Error('A rep belongs to a player outside the lineup.')
      rows.push(
        [
          practice.id, practice.localDate, drill.id, plainText(drill.name), r.playerId,
          plainText(label), r.serveType, r.grade, r.sequence, r.capturedAt, r.id,
        ].map(csvField).join(','),
      )
    }
  }
  return csvFile(rows)
}

export function repCsvFilename(bundle: PracticeBundle, now = new Date()): string {
  return `serve-receive-reps_${bundle.practice.localDate}_${bundle.practice.id}_${fileStamp(now)}.csv`
}
