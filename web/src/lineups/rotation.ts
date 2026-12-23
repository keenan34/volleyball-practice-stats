import type { LineupSystem, Spot, Spots } from '../storage/types'

export type Role = 'S' | 'OH' | 'MB' | 'OPP' | 'L'
export const SPOTS: Record<Spot, { role: Role; label: string }> = {
  S1: { role: 'S', label: 'Setter' }, S2: { role: 'S', label: 'Second setter' },
  OH1: { role: 'OH', label: 'Outside 1' }, OH2: { role: 'OH', label: 'Outside 2' },
  MB1: { role: 'MB', label: 'Middle 1' }, MB2: { role: 'MB', label: 'Middle 2' },
  O1: { role: 'OPP', label: 'Opposite' }, O2: { role: 'OPP', label: 'Second opposite' }, L: { role: 'L', label: 'Libero' },
}
export const ROLE_NAME: Record<Role, [one: string, many: string]> = {
  S: ['setter', 'setters'], OH: ['outside', 'outsides'], MB: ['middle', 'middles'], OPP: ['opposite', 'opposites'], L: ['libero', 'liberos'],
}

/** Serving order. Whoever is first serves in rotation 1, and players three apart are always opposite each other. */
export const ORDER: Record<LineupSystem, readonly [Spot, Spot, Spot, Spot, Spot, Spot]> = {
  '5-1': ['S1', 'OH1', 'MB1', 'O1', 'OH2', 'MB2'],
  '6-2': ['S1', 'OH1', 'MB1', 'S2', 'OH2', 'MB2'],
}
/** In a 6-2, the opposite who comes in while a setter is in the front row. Optional. */
export const FRONT_SUB: Partial<Record<Spot, Spot>> = { S1: 'O1', S2: 'O2' }
/** Confirm with the coach: these three take every serve. */
export const RECEIVERS: readonly Spot[] = ['OH1', 'OH2', 'L']

export const spotsOf = (system: LineupSystem): Spot[] => [...ORDER[system], ...(system === '6-2' ? ['O1', 'O2'] as const : []), 'L']
export const isOptional = (system: LineupSystem, spot: Spot): boolean => system === '6-2' && (spot === 'O1' || spot === 'O2')

export interface OnCourt {
  /** 1 is right back and serves. 2, 3 and 4 are the front row from right to left, then 5 and 6. */
  position: number
  /** Whose turn in the order this is. */
  turn: Spot
  /** Who is really standing there, after the libero and any 6-2 change. */
  spot: Spot
  front: boolean
}

/** Rotation 0 to 5: everyone's place while that turn is serving. */
export function onCourt(system: LineupSystem, spots: Spots, rotation: number): OnCourt[] {
  return ORDER[system].map((turn, i) => {
    const position = ((i - rotation + 12) % 6) + 1
    const front = position >= 2 && position <= 4
    let spot: Spot = turn
    const sub = FRONT_SUB[turn]
    if (system === '6-2' && front && sub && spots[sub]) spot = sub
    // Confirm with the coach: the libero never serves, so a middle serves their own turn.
    if (SPOTS[turn].role === 'MB' && !front && position !== 1) spot = 'L'
    return { position, turn, spot, front }
  }).sort((a, b) => a.position - b.position)
}

export const serverIn = (system: LineupSystem, rotation: number): Spot => ORDER[system][rotation]!
/** Front row players who attack. A setter in the back row sets, so with a 5-1 three rotations have only two. */
export const hittersIn = (system: LineupSystem, spots: Spots, rotation: number): Spot[] =>
  onCourt(system, spots, rotation).filter((c) => c.front && !(system === '5-1' && c.spot === 'S1')).map((c) => c.spot)

const ALIASES: Record<string, Role> = { S: 'S', OH: 'OH', MB: 'MB', MH: 'MB', M: 'MB', OPP: 'OPP', RS: 'OPP', L: 'L', DS: 'L' }
/** Roster positions such as OH/OPP or L/DS, as the roles they can fill. */
export const rolesOf = (position: string | undefined): Role[] =>
  [...new Set((position ?? '').toUpperCase().split(/[^A-Z]+/).flatMap((p) => ALIASES[p] ?? []))]
