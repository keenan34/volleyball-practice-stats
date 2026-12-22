import { strToU8, zipSync } from 'fflate'

type Value = string | number | { f: string; v: number }
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;')

function sheet(cells: Record<string, Value>): Uint8Array {
  const rows = new Map<string, string[]>()
  for (const [ref, v] of Object.entries(cells)) {
    const row = ref.replace(/\D/g, '')
    const xml =
      typeof v === 'string' ? `<c r="${ref}" t="inlineStr"><is><t>${esc(v)}</t></is></c>`
        : typeof v === 'number' ? `<c r="${ref}" s="1"><v>${v}</v></c>`
          : `<c r="${ref}"><f>${v.f}</f><v>${v.v}</v></c>`
    rows.set(row, [...(rows.get(row) ?? []), xml])
  }
  return strToU8(`<worksheet><sheetData>${[...rows].map(([r, c]) => `<row r="${r}">${c.join('')}<c r="Z${r}" s="2"/></row>`).join('')}</sheetData></worksheet>`)
}

/** Made-up players and numbers, laid out like the coach's workbook. */
export const CURRENT: Record<string, Value> = {
  B2: 'Floats', C2: 3, D2: 2, E2: 1, F2: 0, G2: 'Avg', H2: 'Volume',
  B3: 'Avery (Floats)', C3: 3, D3: 2, E3: 1, F3: 0, H3: { f: 'SUM(C3:F3)', v: 6 },
  B4: 'Jo (Floats)', C4: 1, D4: 1, E4: 0, F4: 1, H4: { f: 'SUM(C4:F4)', v: 3 },
  J2: 'Tops', K2: 3, L2: 2, M2: 1, N2: 0, O2: 'Avg', P2: 'Volume',
  J3: 'Avery (Tops)', K3: 0, L3: 2, M3: 1, N3: 1, P3: { f: 'SUM(K3:N3)', v: 4 },
  J4: 'Jo (Tops)', K4: 1, L4: 0, M4: 0, N4: 0, P4: { f: 'SUM(K4:N4)', v: 1 },
}
// 46301 is 2026-10-06.
export const OLD: Record<string, Value> = {
  A1: '4F', B1: '4T', C1: '7F', D1: '7T',
  A2: 46301,
  A3: 3, B3: 0, C3: 2,
  A4: 2, B4: 2,
  A5: '2.5 (2)', B5: '1 (3)', C5: 'n/a',
  A7: 1, D7: 3,
}

/** Attacking in three situations, serving and short court. */
export const OTHER: Record<string, Record<string, Value>> = {
  'Attacking Stats': {
    B3: 'TOTAL', C3: 'K', D3: 'E', E3: 'Att', J3: 'IN SYSTEM', K3: 'K', L3: 'E', M3: 'Att', N3: '#VALUE!',
    A4: 'OH', B4: 'Avery', C4: 6, D4: 3, E4: 14, J4: 'Avery', K4: 5, L4: 1, M4: 8,
    A6: 'MB', B6: 'Jo P', C6: 1, D6: 2, E6: 4, J6: 'Jo P', K6: 1, L6: 2, M6: 4,
    B20: 'MED SYSTEM', C20: 'K', D20: 'E', E20: 'Att', J20: 'OUT SYSTEM', K20: 'K', L20: 'E', M20: 'Att',
    B21: 'Avery', C21: 1, D21: 1, E21: 4, J21: 'Avery', L21: 1, M21: 2,
    B23: 'Jo P', J23: 'Jo P',
  },
  'Serve Stats': { B2: 'Top Server', C2: 'A', D2: 'E', E2: 'S', B3: 'Avery', C3: 2, D3: 1, E3: 10, B4: 'Jo P', D4: 3, E4: 5 },
  'Short Court': { B1: 'Name', C1: 'W', D1: 'L', G1: 46301, B2: 'Avery', C2: 3, D2: 1, G2: 'Avery/Jo P', B3: 'Jo P', C3: 1, D3: 3 },
}

export function workbook(current = CURRENT, old: Record<string, Value> | null = OLD, other: Record<string, Record<string, Value>> = {}): Uint8Array {
  const extra = Object.entries(other)
  const names = ['Stat Pass', ...(old ? ['Stat Pass Old'] : []), ...extra.map(([name]) => name)]
  return zipSync({
    'xl/workbook.xml': strToU8(`<workbook><sheets>${names.map((n, i) => `<sheet name="${n}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets></workbook>`),
    'xl/_rels/workbook.xml.rels': strToU8(`<Relationships>${names.map((_, i) => `<Relationship Id="rId${i + 1}" Target="worksheets/sheet${i + 1}.xml"/>`).join('')}</Relationships>`),
    'xl/worksheets/sheet1.xml': sheet(current),
    ...(old ? { 'xl/worksheets/sheet2.xml': sheet(old) } : {}),
    ...Object.fromEntries(extra.map(([, cells], i) => [`xl/worksheets/sheet${i + (old ? 3 : 2)}.xml`, sheet(cells)])),
  })
}
