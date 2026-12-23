import { SPOT_IDS } from './types'

export const LINEUP_NAME_LENGTH = 40

/** Checked before saving, and again on anything from a backup or the server. */
export function isLineup(v: object): boolean {
  const { id, name, system, spots } = v as Record<string, unknown>
  if (typeof id !== 'string' || typeof name !== 'string' || !name || name.length > LINEUP_NAME_LENGTH) return false
  if ((system !== '5-1' && system !== '6-2') || typeof spots !== 'object' || spots === null) return false
  const entries = Object.entries(spots)
  const ids = entries.map(([, playerId]) => playerId as unknown)
  return entries.every(([spot]) => (SPOT_IDS as readonly string[]).includes(spot)) && ids.every((x) => typeof x === 'string') && new Set(ids).size === ids.length
}
