import { strFromU8, unzipSync } from 'fflate'
import { ValidationError } from '../storage/types'

export interface Cell {
  /** Address such as B12. */
  ref: string
  row: number
  col: number
  value: string | number
  formula: boolean
}

const MAX_BYTES = 10 * 1024 * 1024
const MAX_UNPACKED = 60 * 1024 * 1024

const decode = (xml: string): string =>
  xml.replace(/&(?:#x([\da-f]+)|#(\d+)|(\w+));/gi, (all, hex, dec, name) => {
    if (hex) return String.fromCodePoint(parseInt(hex, 16))
    if (dec) return String.fromCodePoint(Number(dec))
    return ({ amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" } as Record<string, string>)[name] ?? all
  })
const attr = (tag: string, name: string): string | undefined => {
  const found = new RegExp(`(?:^|\\s)${name}="([^"]*)"`).exec(tag)?.[1]
  return found === undefined ? undefined : decode(found)
}
// Phonetic guides repeat the text in another script, so they are dropped.
const textOf = (xml: string): string =>
  [...xml.replace(/<rPh\b[\s\S]*?<\/rPh>/g, '').matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)].map((m) => decode(m[1]!)).join('')
const column = (letters: string): number => [...letters].reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0)

/** Reads cell values from an .xlsx file, entirely on this device. */
export function readWorkbook(bytes: Uint8Array): Map<string, Cell[]> {
  if (bytes.length > MAX_BYTES) throw new ValidationError('That file is too large to be the stats workbook.')
  let files: Record<string, Uint8Array>
  try {
    let size = 0
    files = unzipSync(bytes, {
      filter: (f) => {
        if (!f.name.endsWith('.xml') && !f.name.endsWith('.rels')) return false
        size += f.originalSize
        if (size > MAX_UNPACKED) throw new Error('too large')
        return true
      },
    })
  } catch {
    throw new ValidationError('That file is not an Excel workbook (.xlsx).')
  }
  const read = (path: string) => (files[path] ? strFromU8(files[path]) : '')
  const book = read('xl/workbook.xml')
  if (!book) throw new ValidationError('That file is not an Excel workbook (.xlsx).')

  const strings = [...read('xl/sharedStrings.xml').matchAll(/<si>([\s\S]*?)<\/si>/g)].map((m) => textOf(m[1]!))
  const targets = new Map(
    [...read('xl/_rels/workbook.xml.rels').matchAll(/<Relationship\b([^>]*)>/g)].map((m) => [attr(m[1]!, 'Id'), attr(m[1]!, 'Target')]),
  )
  const sheets = new Map<string, Cell[]>()
  for (const [, tag] of book.matchAll(/<sheet\b([^>]*)>/g)) {
    const target = targets.get(attr(tag!, 'r:id')) ?? ''
    const xml = read(target.startsWith('/') ? target.slice(1) : `xl/${target}`)
    const cells: Cell[] = []
    for (const [, head, body = ''] of xml.matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const ref = attr(head!, 'r')
      const at = ref && /^([A-Z]+)(\d+)$/.exec(ref)
      if (!ref || !at) continue
      const type = attr(head!, 't')
      const raw = /<v(?:\s[^>]*)?>([\s\S]*?)<\/v>/.exec(body)?.[1]
      const value =
        type === 'inlineStr' ? textOf(body)
          : raw === undefined ? undefined
            : type === 's' ? strings[Number(raw)]
              : type === 'str' || type === 'e' || type === 'b' || type === 'd' ? decode(raw)
                : Number(raw)
      if (value === undefined || value === '' || Number.isNaN(value)) continue
      cells.push({ ref, row: Number(at[2]), col: column(at[1]!), value, formula: /<f[\s/>]/.test(body) })
    }
    sheets.set(attr(tag!, 'name') ?? '', cells)
  }
  return sheets
}
