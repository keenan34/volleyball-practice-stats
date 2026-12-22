import type { StatInput } from '../storage/types'
import { ValidationError } from '../storage/types'
import type { Cell } from './xlsx'

export interface SheetStat extends Omit<StatInput, 'playerId'> {
  name: string
}

interface Table {
  title: RegExp
  heads: [RegExp, RegExp, RegExp?]
}
const ATTACK: [RegExp, RegExp, RegExp] = [/^k(ills?)?$/i, /^e(rrors?)?$/i, /^att(empts)?$/i]

/** Tables of a name followed by counts. Each ends where another table starts in its column. */
function readTable(tab: string, cells: Cell[], { title, heads }: Table): { name: string; n: number[]; ref: string }[] {
  const at = new Map(cells.map((c) => [`${c.row}/${c.col}`, c]))
  const matches = (c: Cell | undefined, r: RegExp) => typeof c?.value === 'string' && r.test(c.value.trim())
  const head = cells.find((c) => matches(c, title) && heads.every((h, i) => matches(at.get(`${c.row}/${c.col + 1 + i}`), h!)))
  if (!head) return []
  const rows: { name: string; n: number[]; ref: string }[] = []
  for (const c of cells.filter((x) => x.col === head.col && x.row > head.row).sort((a, b) => a.row - b.row)) {
    if (typeof c.value !== 'string') continue
    const counts = heads.map((_, i) => at.get(`${c.row}/${c.col + 1 + i}`)?.value)
    if (counts.some((v) => typeof v === 'string')) break // The headings of the next table.
    if (counts.every((v) => v === undefined)) continue // Listed, but with nothing recorded.
    const n = counts.map((v) => (v ?? 0) as number)
    if (n.some((v) => !Number.isInteger(v) || v < 0)) throw new ValidationError(`${tab}: the counts for ${c.value} in ${c.ref} are not whole numbers.`)
    if (n[2] !== undefined && n[0]! + n[1]! > n[2]) throw new ValidationError(`${tab}: ${c.value} in ${c.ref} has more results than attempts.`)
    if (rows.some((r) => r.name === (c.value as string).trim())) throw new ValidationError(`${tab} lists ${c.value} twice.`)
    rows.push({ name: c.value.trim(), n, ref: c.ref })
  }
  return rows
}

/** Attacking, serving and short court totals. A workbook without these tabs gives none. */
export function readStats(find: (tab: string) => Cell[] | undefined, issues: string[]): SheetStat[] {
  const stats: SheetStat[] = []
  const attacking = find('attacking stats')
  if (attacking) {
    const summed = new Map<string, number[]>()
    for (const [context, title] of [['in', /^in[ -]system$/i], ['medium', /^med(ium)?[ -]system$/i], ['out', /^out([ -]of)?[ -]system$/i]] as const) {
      for (const { name, n, ref } of readTable('Attacking Stats', attacking, { title, heads: ATTACK })) {
        if (n[2] === 0) continue
        stats.push({ name, kind: 'attack', context, good: n[0]!, bad: n[1]!, total: n[2]!, sourceCell: ref })
        summed.set(name, (summed.get(name) ?? [0, 0, 0]).map((v, i) => v + n[i]!))
      }
    }
    const totals = readTable('Attacking Stats', attacking, { title: /^total$/i, heads: ATTACK })
    for (const { name, n } of totals) {
      const s = summed.get(name) ?? [0, 0, 0]
      if (s.some((v, i) => v !== n[i])) issues.push(`Attacking Stats: ${name}’s total does not equal the three situations added together. Using the situations.`)
    }
  }
  for (const { name, n, ref } of readTable('Serve Stats', find('serve stats') ?? [], { title: /server/i, heads: [/^a(ces?)?$/i, /^e(rrors?)?$/i, /^s(erves?)?$/i] })) {
    if (n[2]! > 0) stats.push({ name, kind: 'serve', context: null, good: n[0]!, bad: n[1]!, total: n[2]!, sourceCell: ref })
  }
  for (const { name, n, ref } of readTable('Short Court', find('short court') ?? [], { title: /^name$/i, heads: [/^w(ins?)?$/i, /^l(osses)?$/i] })) {
    if (n[0]! + n[1]! > 0) stats.push({ name, kind: 'short-court', context: null, good: n[0]!, bad: n[1]!, total: n[0]! + n[1]!, sourceCell: ref })
  }
  return stats
}
