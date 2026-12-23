import type { Player } from '../storage/types'

export const DETAIL_LENGTH = 12
/** Position, height and class year are short words from the team page, such as OH, 6'2" and Fr. */
export const isDetail = (v: unknown): v is string => typeof v === 'string' && v.length <= DETAIL_LENGTH

/** Everything known about a player besides their name, in one line. */
export const about = (p: Pick<Player, 'jersey' | 'position' | 'height' | 'year' | 'active'>, none = ''): string =>
  [p.jersey ? `#${p.jersey}` : none, p.position, p.height, p.year, !p.active && 'Inactive'].filter(Boolean).join(' · ')
