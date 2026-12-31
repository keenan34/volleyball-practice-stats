import type { ScoutingReport } from './types'

/** What our coaches call a set. `id` is the name VolleyMetrics uses, so new reports pick it up too. */
export interface SetName {
  id: string
  name: string
  updatedAt: string
}
export interface SetNamesData {
  names: SetName[]
}

/** One shared document for the whole team. */
export const SET_NAMES_KEY = 'setnames'
export const SET_NAME_LENGTH = 24

export const isSetName = (v: SetName): boolean =>
  typeof v === 'object' && v !== null && [v.id, v.name, v.updatedAt].every((x) => typeof x === 'string') &&
  v.id !== '' && v.name.trim() !== '' && v.name.length <= SET_NAME_LENGTH

/** Every set call in these reports, most used first. */
export function setCalls(reports: readonly ScoutingReport[]): string[] {
  const uses = new Map<string, number>()
  const add = (name: string, n: number) => uses.set(name, (uses.get(name) ?? 0) + n)
  for (const r of reports) {
    for (const s of r.setTypes) add(s.name, s.attempts)
    // Some calls appear only on one hitter's page. Rotation pages use the same field for the rotation.
    for (const s of r.shots) if (s.skill === 'attack' && s.rotation === null) add(s.category, 0)
  }
  return [...uses].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([name]) => name)
}

/** The first name two calls would share, or null. Two calls with one name could not be told apart. */
export function sharedName(names: readonly string[]): string | null {
  const seen = new Set<string>()
  for (const name of names) {
    const key = name.trim().toLowerCase()
    if (seen.has(key)) return name.trim()
    seen.add(key)
  }
  return null
}

/** Automatic notes are saved with the VolleyMetrics name, so a later rename still reaches them. */
export const noteWithOurName = (note: string, nameOf: (call: string) => string): string =>
  note.replace('Out-of-system Hut sets', () => `Out-of-system ${nameOf('Hut')} sets`)
