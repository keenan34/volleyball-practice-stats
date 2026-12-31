import { isGrade, SERVE_LABEL, type Grade, type GradeCounts, type ServeType } from '../scoring/scoring'
import { ValidationError, type HistoryInput, type Player } from '../storage/types'
import { readStats, type SheetStat } from './totals'
import type { Cell } from './xlsx'

export interface SheetTotal {
  name: string
  serveType: ServeType
  counts: GradeCounts
  sourceCell: string
}
export interface SheetGrade {
  jersey: string
  serveType: ServeType
  grade: Grade
  /** null for grades that sit under no date. */
  localDate: string | null
  order: number
  sourceCell: string
}
export interface PassingWorkbook {
  totals: SheetTotal[]
  grades: SheetGrade[]
  /** Attacking, serving and short court. */
  stats: SheetStat[]
  /** Things in the sheet that do not add up. None of them change what is imported. */
  issues: string[]
}

const KEYS = ['n0', 'n1', 'n2', 'n3'] as const
export const sum = (c: GradeCounts): number => c.n0 + c.n1 + c.n2 + c.n3
const zero = (): GradeCounts => ({ n0: 0, n1: 0, n2: 0, n3: 0 })
const serveOf = (text: string): ServeType => (/^f/i.test(text) ? 'float' : 'topspin')

// Excel counts days from 1899-12-30. Nothing else in these tabs is anywhere near this large.
const isExcelDate = (c: Cell): c is Cell & { value: number } =>
  typeof c.value === 'number' && !c.formula && c.value > 36_526 && c.value < 73_051
const toDate = (serial: number): string =>
  new Date(Date.UTC(1899, 11, 30) + Math.floor(serial) * 86_400_000).toISOString().slice(0, 10)

/** Rows such as "Name (Floats)", with counts under headings 3, 2, 1 and 0. */
function readTotals(cells: Cell[], issues: string[]): SheetTotal[] {
  const at = new Map(cells.map((c) => [`${c.row}/${c.col}`, c]))
  const totals: SheetTotal[] = []
  for (const c of cells) {
    const label = typeof c.value === 'string' && /^(.+?)\s*\(\s*(floats?|tops?|topspin)\s*\)$/i.exec(c.value.trim())
    if (!label) continue
    const counts = zero()
    const seen = new Set<Grade>()
    for (let i = 1; i <= 4; i++) {
      let heading: Grade | null = null
      for (let row = c.row - 1; row > 0 && heading === null; row--) {
        const above = at.get(`${row}/${c.col}`)
        // The heading row is the first one above that is not another player.
        if (above && typeof above.value === 'string' && /\(/.test(above.value)) continue
        const cell = at.get(`${row}/${c.col + i}`)
        if (cell && isGrade(cell.value)) heading = cell.value
        break
      }
      const n = at.get(`${c.row}/${c.col + i}`)?.value ?? 0
      if (heading === null || seen.has(heading)) throw new ValidationError(`Stat Pass: could not read the grade headings above ${c.ref}.`)
      if (typeof n !== 'number' || !Number.isInteger(n) || n < 0) throw new ValidationError(`Stat Pass: the counts for ${c.value} are not whole numbers.`)
      seen.add(heading)
      counts[`n${heading}`] = n
    }
    const volume = at.get(`${c.row}/${c.col + 6}`)?.value
    if (typeof volume === 'number' && volume !== sum(counts)) {
      issues.push(`Stat Pass: ${c.value} shows ${volume} reps, but its grades add up to ${sum(counts)}.`)
    }
    const name = label[1]!.trim()
    const serveType = serveOf(label[2]!)
    if (totals.some((t) => t.name === name && t.serveType === serveType)) throw new ValidationError(`Stat Pass lists ${c.value} twice.`)
    totals.push({ name, serveType, counts, sourceCell: c.ref })
  }
  return totals
}

/** One grade per cell, under headings such as 12F and 12T, in blocks that start with a date. */
function readGrades(cells: Cell[], issues: string[]): SheetGrade[] {
  const columns = new Map<number, { jersey: string; serveType: ServeType; title: string }>()
  for (const c of cells) {
    const head = c.row === 1 && /^(\d+)\s*([FT])$/i.exec(String(c.value).trim())
    if (head) columns.set(c.col, { jersey: head[1]!, serveType: serveOf(head[2]!), title: String(c.value) })
  }
  const grades: SheetGrade[] = []
  const typed = new Map<number, { count: number; ref: string }>()
  const rows = new Map<number, Cell[]>()
  for (const c of cells) if (c.row > 1) rows.set(c.row, [...(rows.get(c.row) ?? []), c])
  let date: string | null = null
  let order = 0
  for (const [, row] of [...rows].sort(([a], [b]) => a - b)) {
    const day = row.find(isExcelDate)
    if (day) {
      date = toDate(day.value)
      continue
    }
    let summary = false
    for (const c of [...row].sort((a, b) => a.col - b.col)) {
      const column = columns.get(c.col)
      if (!column || c.formula) continue
      if (typeof c.value === 'string') {
        const total = /^[\d.]+\s*\((\d+)\)$/.exec(c.value.trim())
        if (total) typed.set(c.col, { count: Number(total[1]), ref: c.ref })
        else if (!/^n\/?a$/i.test(c.value.trim())) issues.push(`Stat Pass Old: skipped “${c.value}” in ${c.ref}.`)
        summary = true
      } else if (isGrade(c.value)) {
        grades.push({
          jersey: column.jersey, serveType: column.serveType, grade: c.value, localDate: date, order: order++, sourceCell: c.ref,
        })
      } else {
        issues.push(`Stat Pass Old: skipped ${c.value} in ${c.ref}, which is not a grade from 0 to 3.`)
      }
    }
    // A summary row closes its date. Grades below it are undated until the next date.
    if (summary) date = null
  }
  for (const [col, { count, ref }] of typed) {
    const column = columns.get(col)!
    const found = grades.filter((g) => g.jersey === column.jersey && g.serveType === column.serveType).length
    if (found !== count) issues.push(`Stat Pass Old: ${column.title} is typed as ${count} reps in ${ref}, but has ${found} grades. Using the grades.`)
  }
  return grades
}

export function readPassing(sheets: Map<string, Cell[]>): PassingWorkbook {
  const find = (name: string) => [...sheets].find(([n]) => n.trim().toLowerCase() === name)?.[1]
  const issues: string[] = []
  const current = find('stat pass')
  if (!current) throw new ValidationError('This workbook has no Stat Pass tab.')
  const totals = readTotals(current, issues)
  if (totals.length === 0) throw new ValidationError('The Stat Pass tab has no rows such as “Name (Floats)”.')
  return { totals, grades: readGrades(find('stat pass old') ?? [], issues), stats: readStats(find, issues), issues }
}

const words = (text: string) => text.toLowerCase().split(/\s+/).filter(Boolean)
const plainNumber = (jersey: string) => jersey.trim().replace(/^0+(?=\d)/, '')
const only = <T,>(list: T[]): T | null => (list.length === 1 ? list[0]! : null)

const NICKNAME_GROUPS: readonly (readonly string[])[] = [
  ['john', 'jack', 'johnny'],
  ['william', 'bill', 'billy', 'will', 'willy', 'liam'],
  ['robert', 'bob', 'bobby', 'rob', 'robbie'],
  ['richard', 'rick', 'ricky', 'rich', 'richie'],
  ['james', 'jim', 'jimmy', 'jamie'],
  ['charles', 'chuck', 'charlie'],
  ['edward', 'ed', 'eddie', 'ted', 'teddy'],
  ['theodore', 'theo', 'ted', 'teddy'],
  ['henry', 'hank', 'harry'],
  ['joseph', 'josef', 'joe', 'joey'],
  ['michael', 'mike', 'mikey', 'mick', 'mickey'],
  ['thomas', 'tom', 'tommy'],
  ['jacob', 'jake'],
  ['anthony', 'tony'],
  ['andrew', 'andy', 'drew'],
  ['alexander', 'alex', 'xander'],
  ['lawrence', 'larry'],
  ['lucas', 'luke'],
  ['oliver', 'ollie'],
  ['elizabeth', 'liz', 'lizzy', 'beth', 'betty', 'eliza'],
  ['margaret', 'maggie', 'meg', 'peggy'],
  ['katherine', 'catherine', 'kate', 'katie', 'kathy', 'cathy'],
  ['rebecca', 'becca', 'becky'],
  ['abigail', 'abby'],
  ['victoria', 'vicky', 'tori'],
  ['madeline', 'maddie', 'maddy'],
]

const NICKNAMES = new Map<string, Set<string>>()
for (const group of NICKNAME_GROUPS) {
  for (const name of group) {
    const set = NICKNAMES.get(name) ?? new Set<string>()
    for (const other of group) set.add(other)
    NICKNAMES.set(name, set)
  }
}

export const matchJersey = (jersey: string, players: readonly Player[]): string | null =>
  only(players.filter((p) => p.active && plainNumber(p.jersey) === plainNumber(jersey)))?.id ?? null

/**
 * A whole-word match first, then initials, then a common first-name nickname, then a nickname
 * sharing its first three letters. Only if unambiguous. In "Jo P" the last letter must fit the
 * surname, so it never matches Jo Smith.
 */
export function matchName(name: string, players: readonly Player[]): string | null {
  let wanted = words(name)
  let active = players.filter((p) => p.active)
  const initial = wanted.length > 1 && wanted.at(-1)!.replace('.', '').length === 1 ? wanted.at(-1)![0]! : null
  if (initial) {
    active = active.filter((p) => words(p.displayName).at(-1)?.startsWith(initial))
    wanted = wanted.slice(0, -1)
  }
  const exact = active.filter((p) => wanted.every((w) => words(p.displayName).includes(w)))
  if (exact.length > 0) return only(exact)?.id ?? null
  const initials = active.filter((p) => words(p.displayName).map((w) => w[0]).join('') === wanted[0])
  if (wanted[0]!.length > 1 && initials.length > 0) return only(initials)?.id ?? null
  const nickname = active.filter((p) => {
    const parts = words(p.displayName)
    return wanted.every((w) => parts.includes(w) || (parts[0] !== undefined && (NICKNAMES.get(w)?.has(parts[0]) ?? false)))
  })
  if (nickname.length > 0) return only(nickname)?.id ?? null
  const start = wanted[0]?.slice(0, 3) ?? ''
  if (start.length < 3) return null
  return only(active.filter((p) => words(p.displayName).some((w) => w.startsWith(start))))?.id ?? null
}

export interface Matches {
  /** Player ID for each name or number, or null to leave it out. */
  names: Record<string, string | null>
  jerseys: Record<string, string | null>
}

const key = (playerId: string, serve: ServeType) => `${playerId}/${serve}`

function tally(book: PassingWorkbook, m: Matches) {
  const old = new Map<string, GradeCounts>()
  for (const g of book.grades) {
    const id = m.jerseys[g.jersey]
    if (!id) continue
    const k = key(id, g.serveType)
    const c = old.get(k) ?? zero()
    c[`n${g.grade}`] += 1
    old.set(k, c)
  }
  const current = new Map<string, SheetTotal>()
  for (const t of book.totals) {
    const id = m.names[t.name]
    if (id) current.set(key(id, t.serveType), t)
  }
  return { old, current }
}

/**
 * Lists where the old tab cannot be part of the Stat Pass totals. An empty list means every
 * old count fits inside the matching total, so the totals very likely include the old tab.
 */
export function misfits(book: PassingWorkbook, m: Matches): string[] {
  const { old, current } = tally(book, m)
  const out: string[] = []
  for (const g of new Map(book.grades.map((x) => [`${x.jersey}/${x.serveType}`, x])).values()) {
    const id = m.jerseys[g.jersey]
    if (!id) continue
    const had = old.get(key(id, g.serveType))!
    const now = current.get(key(id, g.serveType))
    if (!now || KEYS.some((n) => had[n] > now.counts[n])) out.push(`${g.jersey} ${SERVE_LABEL[g.serveType]}`)
  }
  return out
}

/** Whether one table counts the same player twice. A player may be spelled differently in different tabs. */
export function duplicates(book: PassingWorkbook, m: Matches): boolean {
  const seen = new Set<string>()
  const repeated = (table: string, id: string | null | undefined) => {
    if (!id) return false
    const k = `${table}/${id}`
    return seen.size === seen.add(k).size
  }
  return (
    Object.values(m.jerseys).some((id) => repeated('jersey', id)) ||
    book.totals.some((t) => repeated(t.serveType, m.names[t.name])) ||
    book.stats.some((s) => repeated(`${s.kind}/${s.context}`, m.names[s.name]))
  )
}

/**
 * With `included`, stores the old grades plus whatever Stat Pass has beyond them.
 * Otherwise stores both tabs in full. An optional `undatedDate` assigns a date to reps and counts
 * that had none in the workbook.
 */
export function buildHistory(
  book: PassingWorkbook,
  m: Matches,
  fileName: string,
  included: boolean,
  undatedDate: string | null = null,
): HistoryInput {
  if (duplicates(book, m)) throw new ValidationError('Two names or two numbers are matched to the same player.')
  if (included && misfits(book, m).length > 0) throw new ValidationError('The old tab does not fit inside the Stat Pass totals.')
  const { old, current } = tally(book, m)
  const reps = book.grades.flatMap(({ jersey, ...g }) => {
    const playerId = m.jerseys[jersey]
    return playerId ? [{ ...g, localDate: g.localDate ?? undatedDate, playerId }] : []
  })
  const counts = [...current].flatMap(([k, t]) => {
    const before = included ? (old.get(k) ?? zero()) : zero()
    const left = zero()
    for (const n of KEYS) left[n] = t.counts[n] - before[n]
    return sum(left) > 0
      ? [{ playerId: k.split('/')[0]!, serveType: t.serveType, ...left, ...(undatedDate ? { localDate: undatedDate } : {}), sourceCell: t.sourceCell }]
      : []
  })
  const stats = book.stats.flatMap(({ name, ...s }) => {
    const playerId = m.names[name]
    return playerId ? [{ ...s, ...(undatedDate ? { localDate: undatedDate } : {}), playerId }] : []
  })
  return { fileName, reps, counts, stats }
}
