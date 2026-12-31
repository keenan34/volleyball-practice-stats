import type { OpponentPlayer, OpponentRoster, ScoutedPlayer } from './types'

const HEIGHT = /(?<![\d-])([4-7])\s*(?:['’′]|-)\s*(\d{1,2})(?![\d-])/
const YEARS: Record<string, string> = {
  fr: 'Fr.', freshman: 'Fr.', so: 'So.', sophomore: 'So.', jr: 'Jr.', junior: 'Jr.', sr: 'Sr.', senior: 'Sr.',
  gr: 'Gr.', graduate: 'Gr.', grad: 'Gr.', '5th': '5th', fifth: '5th',
}
const YEAR = /(?:^|Academic Year\s*)(?:(?:R|RS|Redshirt)[-. ]+)?(freshman|sophomore|junior|senior|graduate|grad|fifth|5th|fr|so|jr|sr|gr)\b/i
const WORDS: readonly (readonly [RegExp, string])[] = [
  [/outside(?: hitter)?/gi, 'OH'], [/opposite(?: hitter)?/gi, 'OPP'], [/right[- ]side(?: hitter)?/gi, 'RS'],
  [/middle(?: blocker| hitter)?/gi, 'MB'], [/defensive specialist/gi, 'DS'], [/libero/gi, 'L'], [/setter/gi, 'S'],
]
const ONE = '(?:OH|OPP|OP|O|RS|MB|MH|M|S|LIB|L|DS|UT|UTL|H)'
const POSITION = new RegExp(`^(${ONE}(?:\\s*[/,]\\s*${ONE})*)(?=\\s|$)`)

const shorten = (line: string) => WORDS.reduce((s, [word, short]) => s.replace(word, short), line)
const position = (line: string) => POSITION.exec(shorten(line))?.[1]?.replace(/\s+/g, '').replace(/,/g, '/') ?? ''
const height = (line: string) => {
  const m = HEIGHT.exec(line)
  return m && Number(m[2]) < 12 ? `${m[1]}'${m[2]}"` : ''
}
const year = (line: string) => YEARS[YEAR.exec(line)?.[1]?.toLowerCase() ?? ''] ?? ''
const isName = (line: string) => line.length <= 60 && /^\p{L}[\p{L}\p{M}.'’‘-]*(?: [\p{L}\p{M}(“"][\p{L}\p{M}.'’‘()"”“-]*)+$/u.test(line)

/**
 * Reads a roster page copied whole from a college's athletics website. Each site lays it out
 * differently, but a number on its own, followed by a name, always starts a player.
 */
export function parseOpponentRoster(text: string): Omit<OpponentRoster, 'savedAt'> {
  const lines = text.replace(/Jersey Number\s*/g, '\n').split(/[\r\n\t]+/).map((l) => l.replace(/\s+/g, ' ').trim()).filter(Boolean)
  const starts = lines.flatMap((l, i) => (/^#?\d{1,3}$/.test(l) && isName(lines[i + 1] ?? '') ? [i] : []))
  // Cards put "OH 6'2"" above the number. Tables put it after the name.
  const above = (i: number) => (position(lines[i - 1] ?? '') || /^[4-7]\s*['’′-]/.test(lines[i - 1] ?? '') ? lines[i - 1]! : '')
  const cards = starts.length > 0 && above(starts[0]!) !== ''
  const players: OpponentPlayer[] = []
  starts.forEach((start, n) => {
    const next = starts[n + 1]
    const end = Math.min(next === undefined ? lines.length : cards ? next - 1 : next, start + 8)
    const after = lines.slice(start + 2, end)
    const first = (read: (line: string) => string) => (cards ? read(above(start)) : '') || after.map(read).find(Boolean) || ''
    const player: OpponentPlayer = {
      jersey: lines[start]!.replace('#', ''), name: lines[start + 1]!,
      position: first((l) => position(l.replace(/^Position:?\s*/, ''))).slice(0, 12), height: first(height), year: after.map(year).find(Boolean) ?? '',
    }
    if (!players.some((p) => p.jersey === player.jersey && p.name === player.name)) players.push(player)
  })
  return { season: /\b(20\d\d)(?:-\d\d)?\b[^\n]{0,30}Roster/i.exec(text)?.[1] ?? '', players }
}

export const isOpponentRoster = (v: unknown): v is OpponentRoster => {
  const r = v as OpponentRoster | null
  return typeof r === 'object' && r !== null && typeof r.season === 'string' && typeof r.savedAt === 'string' && Array.isArray(r.players) &&
    r.players.every((p) => typeof p === 'object' && p !== null && [p.jersey, p.name, p.position, p.height, p.year].every((x) => typeof x === 'string'))
}

export interface RosterChange {
  back: { player: ScoutedPlayer; now: OpponentPlayer }[]
  gone: ScoutedPlayer[]
  /** On the roster but not in the report. */
  fresh: OpponentPlayer[]
}

const words = (name: string) => name.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().split(/[^\p{L}]+/u).filter(Boolean)
/** A report often has only the last name, and sometimes has the first and last names swapped. */
export const sameName = (short: string, full: string): boolean => {
  const have = words(full)
  const want = words(short)
  return want.length > 0 && want.every((w) => have.includes(w))
}

export function compareRoster(players: readonly ScoutedPlayer[], roster: Pick<OpponentRoster, 'players'>): RosterChange {
  const left = [...roster.players]
  const found = new Map<string, OpponentPlayer>()
  // The same number first, so two players who share a last name are not mixed up.
  for (const sameNumber of [true, false]) {
    for (const p of players) {
      if (found.has(p.id)) continue
      const i = left.findIndex((r) => sameName(p.name, r.name) && (!sameNumber || r.jersey === p.jersey))
      if (i >= 0) found.set(p.id, left.splice(i, 1)[0]!)
    }
  }
  return {
    back: players.flatMap((player) => { const now = found.get(player.id); return now ? [{ player, now }] : [] }),
    gone: players.filter((p) => !found.has(p.id)),
    fresh: left,
  }
}

/** Height, year and so on, in one line. */
export const rosterDetails = (p: OpponentPlayer): string => [p.position, p.height, p.year].filter(Boolean).join(' · ')

/** New players who would pass, or who would hit. A player with no listed position could do either. */
export const newFor = (job: 'pass' | 'hit', fresh: readonly OpponentPlayer[]): OpponentPlayer[] =>
  fresh.filter((p) => !p.position || p.position.split('/').some((x) => (job === 'pass' ? /^(OH?|L|LIB|DS|UTL?)$/ : /^(?!(S|L|LIB|DS)$)/).test(x)))

/** Finds a player from the shot charts, which use full names, on the current roster. */
export function onRoster(name: string, change: RosterChange): { now: OpponentPlayer | null; gone: boolean } {
  const back = change.back.find((b) => sameName(name, b.now.name))
  if (back) return { now: back.now, gone: false }
  // Two players can share a last name, and only one of them may have left.
  if (change.gone.some((p) => sameName(p.name, name))) return { now: null, gone: true }
  return { now: change.back.find((b) => sameName(b.player.name, name))?.now ?? null, gone: false }
}
