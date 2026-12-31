import type { HistoricalRep } from './types'

/** The same grade in the same cell is the same rep, whichever import it came from. */
export const repKey = (r: Pick<HistoricalRep, 'sourceCell' | 'playerId' | 'serveType' | 'grade'>): string =>
  `${r.sourceCell}/${r.playerId}/${r.serveType}/${r.grade}`
