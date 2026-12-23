import { SKILLS } from '../reports/board'
import type { PlayerView } from '../reports/reportModel'
import { csvField, csvFile, fileStamp, plainText } from './repCsv'

/** One row per player with every skill side by side. Ranks are blank until there are enough reps. */
export function overviewCsv(players: readonly PlayerView[]): string {
  const head = ['player_id', 'player_label', 'jersey', ...SKILLS.flatMap(({ skill, unit }) => {
    const name = skill.replace('-', '_')
    return [`${name}_value`, `${name}_${unit}`, `${name}_rank`]
  })]
  const lines = players.map((p) => [p.id, plainText(p.name), plainText(p.jersey), ...SKILLS.flatMap(({ skill }) => {
    const e = p.metrics[skill].entry
    return [e?.value ?? '', e?.n ?? '', e?.rank ?? '']
  })])
  return csvFile([head.join(','), ...lines.map((l) => l.map(csvField).join(','))])
}
export const overviewFilename = (now = new Date()): string => `player-overview_${fileStamp(now)}.csv`
