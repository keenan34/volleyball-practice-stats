/** Builds a small made-up report with the same layout as a VolleyMetrics Full Tactical PDF. */
type Text = readonly [x: number, y: number, text: string]
interface Ball { from: readonly [number, number]; to: readonly [number, number]; color: string; dot: boolean }

const GREEN = '0 0.451 0'
const ORANGE = '1 0.678 0.239'
const RED = '1 0 0'
const BLOCKED = '1 0.337 0.118'
const YELLOW = '0.796 0.769 0.239'

const words = (all: readonly Text[]) => all.map(([x, y, t]) => `BT /F1 8 Tf 1 0 0 1 ${x} ${y} Tm (${t.replace(/[()\\]/g, '\\$&')}) Tj ET`).join('\n')
const row = (y: number, cells: readonly (readonly [number, string])[]): Text[] => cells.map(([x, t]) => [x, y, t])

/** A 100 × 200 court with its lower left corner at 100, 100. Balls use the app's own 0 to 100 scale, with the net at 50. */
function court(balls: readonly Ball[]): string {
  const at = ([x, y]: readonly [number, number]) => [100 + x, 300 - y * 2] as const
  return ['0.992 0.961 0.902 rg 0 0 0 RG 100 100 100 200 re B', ...balls.map((b) => {
    const [x1, y1] = at(b.from)
    const [x2, y2] = at(b.to)
    const r = 1.8
    const c = r * 0.5523
    const dot = `${b.color} rg ${x2 + r} ${y2} m ${x2 + r} ${y2 + c} ${x2 + c} ${y2 + r} ${x2} ${y2 + r} c ${x2 - c} ${y2 + r} ${x2 - r} ${y2 + c} ${x2 - r} ${y2} c ${x2 - r} ${y2 - c} ${x2 - c} ${y2 - r} ${x2} ${y2 - r} c ${x2 + c} ${y2 - r} ${x2 + r} ${y2 - c} ${x2 + r} ${y2} c f`
    return `${b.color} RG ${x1} ${y1} m ${x2} ${y2} l S${b.dot ? `\n${dot}` : ''}`
  })].join('\n')
}
const many = (n: number, x: number, y: number, color: string, dot = true): Ball[] =>
  Array.from({ length: n }, (_, i) => ({ from: [90, 46], to: [x + (i % 5), y + (i % 4)], color, dot }))

const ATTACK = ['Points', 'GP', 'Att', 'Ks', 'Ks%', 'Eff', 'FB Eff', 'T Eff', 'Es', 'Es%', 'Bs', 'Bs%', 'Att', 'Eff', 'Aces', 'Es', 'Es%', 'PS%', 'OppR']
const ATTACK_X = [71, 100, 156, 178, 198, 228, 250, 281, 336, 356, 382, 400, 425, 451, 473, 497, 517, 544, 569]
const PASS = ['Att', 'Index', 'GP', 'GP%', 'E&OP%', 'Jump', 'JF', 'FBSO%', 'Bs', 'Digs']
const PASS_X = [152, 171, 197, 216, 242, 278, 310, 331, 367, 438]
const line = (y: number, first: string, xs: readonly number[], values: string): Text[] => [[20, y, first], ...values.split(' ').map((v, i): Text => [xs[i]!, y, v])]

const PAGES: readonly string[] = [
  words([[170, 585, 'Focus Team: Northside College'], [280, 569, 'NSC'], [255, 550, '(2 Matches)'],
    ...row(530, [[100, 'Opponent'], [230, 'Portal ID'], [325, 'Set Results']]),
    ...row(515, [[100, 'West U'], [170, '02/10/2026'], [230, '123456'], [290, '3-1'], [325, '(25-18)']]),
    ...row(500, [[100, 'East Tech'], [170, '02/12/2026'], [230, '123457'], [290, '1-3'], [325, '(18-25)']])]),
  words([[200, 760, 'Hitter Analysis'],
    [20, 740, 'OUTSIDES'], ...row(740, ATTACK.map((t, i) => [ATTACK_X[i]!, t] as const)),
    ...line(725, '10 Alpha', ATTACK_X, '120 8 300 130 43.3 0.290 0.300 0.280 25 8.3 18 6.0 150 -0.050 20 20 13.3 44.0 40.0'),
    ...line(710, '4 Bravo', ATTACK_X, '60 8 120 40 33.3 0.150 0.160 0.140 14 11.7 8 6.7 90 -0.020 5 9 10.0 38.0 46.0'),
    ...line(695, 'NSC', ATTACK_X, '180 8 420 170 40.5 0.250 0.260 0.240 39 9.3 26 6.2 240 -0.040 25 29 12.1 41.0 43.0'),
    [152, 660, 'RECEPTION'], [367, 660, 'OTHERS'], ...row(640, PASS.map((t, i) => [PASS_X[i]!, t] as const)),
    ...line(625, '10 Alpha', PASS_X, '180 2.05 80 44.4 15.0 36.0 52.0 28.0 12 55'),
    ...line(610, '4 Bravo', PASS_X, '200 2.55 130 65.0 5.0 60.0 68.0 33.0 4 80'),
    ...line(595, 'NSC', PASS_X, '380 2.31 210 55.3 9.7 44.0 60.0 30.0 16 135')]),
  words([[226, 309, 'SCORING BY ROTATION'], ...row(295, [[167, 'NSC'], [219, 'R1'], [252, 'R2'], [285, 'R3'], [319, 'R4'], [352, 'R5'], [386, 'R6'], [416, 'TOT']]),
    ...row(267, [[171, 'SO'], [215, '60%'], [249, '62%'], [282, '58%'], [315, '57%'], [349, '68%'], [382, '51%'], [418, '59%']]),
    ...row(197, [[154, 'Pts DIFF'], [221, '4'], [251, '8'], [285, '-2'], [318, '-5'], [355, '12'], [385, '-25'], [421, '-8']])]),
  // 30 kills back left, 10 in play front right, 3 errors wide, 7 block touches with no dot, 2 of them blocked.
  `${words([[200, 760, 'Team Attacking Summary'], [102, 325, 'Go'], [130, 325, 'Attempts'], [170, 325, 'Efficiency'], [135, 312, '50'], [172, 312, '0.280']])}\n${court([
    ...many(30, 10, 82, GREEN), ...many(10, 85, 55, ORANGE), ...many(3, 108, 80, RED), ...many(5, 50, 94.4, GREEN, false), ...many(2, 50, 94.4, BLOCKED, false)])}`,
  // 12 serves passed fairly well and 8 passed well, both to back right.
  `${words([[200, 760, 'Serving Analysis'], [130, 345, 'Demo Alpha'], [130, 312, 'Jump Float'], [202, 290, 'Speed'], [202, 280, 'Medium'], [202, 270, 'Serves'], [202, 260, '20'], [202, 250, 'Ace'], [202, 240, '0%'], [202, 230, 'Error'], [202, 220, '0%']])}\n${court([
    ...many(12, 85, 85, YELLOW), ...many(8, 85, 85, BLOCKED)].map((b) => ({ ...b, from: [50, -5] as const })))}`,
]

export function scoutingPdf(): Buffer {
  const objects = ['<< /Type /Catalog /Pages 2 0 R >>', `<< /Type /Pages /Count ${PAGES.length} /Kids [${PAGES.map((_, i) => `${4 + i * 2} 0 R`).join(' ')}] >>`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    ...PAGES.flatMap((body, i) => [
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 3 0 R >> >> /Contents ${5 + i * 2} 0 R >>`,
      `<< /Length ${body.length} >>\nstream\n${body}\nendstream`])]
  let out = '%PDF-1.4\n'
  const offsets = objects.map((o, i) => { const at = out.length; out += `${i + 1} 0 obj\n${o}\nendobj\n`; return at })
  const start = out.length
  out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}`
  out += `trailer << /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${start}\n%%EOF`
  return Buffer.from(out, 'latin1')
}
