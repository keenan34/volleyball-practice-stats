import { CONTEXTS, efficiency, KIND, type StatRow, type StatView } from '../reports/stats'
import { csvField, csvFile, fileStamp, plainText } from './repCsv'

export const STAT_COLUMNS: Record<StatView, string[]> = {
  attacking: ['player_id', 'player_label', 'situation', 'kills', 'errors', 'attempts', 'hitting_efficiency'],
  serving: ['player_id', 'player_label', 'aces', 'errors', 'serves', 'serve_efficiency'],
  'short-court': ['player_id', 'player_label', 'wins', 'losses', 'games', 'win_rate'],
}

export function statsCsv(view: StatView, rows: readonly StatRow[]): string {
  const lines = rows.flatMap((r) => {
    const who = [r.playerId, plainText(r.label)]
    if (view === 'attacking') {
      return CONTEXTS.filter((c) => r.by[c.context].total > 0).map(({ context }) => {
        const t = r.by[context]
        return [...who, context, t.good, t.bad, t.total, efficiency(t) ?? '']
      })
    }
    const t = r.all
    return [[...who, t.good, t.bad, t.total, (view === 'serving' ? efficiency(t) : t.good / t.total) ?? '']]
  })
  return csvFile([STAT_COLUMNS[view].join(','), ...lines.map((l) => l.map(csvField).join(','))])
}

export const statsFilename = (view: StatView, now = new Date()): string => `${KIND[view]}-totals_${fileStamp(now)}.csv`
