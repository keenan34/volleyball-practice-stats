import type {
  ConferenceRow,
  CourtShot,
  MatchSummary,
  PlayerRole,
  RotationRow,
  ScoutedPlayer,
  ScoutingReport,
  ServeBreakdown,
  SetTypeSummary,
  ShotOutcome,
  ShotPhase,
  ShotSkill,
  TeamTotals,
} from './types'

export interface TextToken {
  str: string
  x: number
  y: number
}

export interface TextRow {
  y: number
  items: TextToken[]
}

interface RectBox {
  xMin: number
  yMin: number
  xMax: number
  yMax: number
}

interface RawLine {
  x1: number
  y1: number
  x2: number
  y2: number
  color: string
  /** The report draws a dot where a ball landed, and none on a block touch. */
  dot: boolean
}

const ROLES: readonly PlayerRole[] = ['OUTSIDES', 'OPPOSITES', 'MIDDLES', 'LIBEROS', 'SETTERS']

/** Normalizes unicode dashes and parses a number, returning null for blanks/dashes. */
export function parseNum(raw: string | undefined): number | null {
  if (!raw) return null
  const clean = raw.replace(/[−–—]/g, '-').replace(/%/g, '').trim()
  if (!clean || clean === '-' || clean === '--') return null
  const n = Number(clean)
  return Number.isFinite(n) ? n : null
}

export function groupRows(items: TextToken[], tolerance = 3.5): TextRow[] {
  const sorted = [...items].filter((i) => i.str.trim()).sort((a, b) => b.y - a.y || a.x - b.x)
  const rows: TextRow[] = []
  for (const item of sorted) {
    const last = rows[rows.length - 1]
    if (last && Math.abs(last.y - item.y) <= tolerance) {
      last.items.push(item)
    } else {
      rows.push({ y: item.y, items: [item] })
    }
  }
  for (const row of rows) row.items.sort((a, b) => a.x - b.x)
  return rows
}

/** Maps a VolleyMetrics RGB hex stroke color to a semantic shot outcome. */
export function classifyColor(hex: string, skill: ShotSkill = 'attack'): ShotOutcome | null {
  const h = hex.toLowerCase()
  // Red-orange is a blocked attack, but on a serve it is one the other team passed well.
  if (h === '#ff561e') return skill === 'attack' ? 'error' : 'inplay'
  if (h === '#cbc43d') return 'inplay' // Yellow: a serve that was passed fairly well.
  if (h === '#007300' || h === '#006400' || h === '#008000') return 'kill'
  if (h === '#659b1e' || h === '#4d8c24' || h === '#669900') return 'good'
  if (h === '#ffad3d' || h === '#ffa500' || h === '#f5a623') return 'inplay'
  if (h === '#ff0000' || h === '#e60000' || h === '#cc0000') return 'error'
  // Fallback RGB channel heuristic for slight PDF color-space rounding
  const m = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/.exec(h)
  if (!m) return null
  const [r, g, b] = [parseInt(m[1]!, 16), parseInt(m[2]!, 16), parseInt(m[3]!, 16)]
  if (r < 40 && g > 80 && g < 160 && b < 40) return 'kill'
  if (r > 70 && r < 140 && g > 120 && b < 60) return 'good'
  if (r > 210 && g > 130 && g < 210 && b < 90) return 'inplay'
  if (r > 210 && g < 50 && b < 50) return 'error'
  return null
}

/** Converts a PDF shot vector inside a court bounding box into normalized 0..100 court coordinates. */
export function normalizeShotToCourt(
  line: Omit<RawLine, 'dot'>,
  box: RectBox,
): { x1: number; y1: number; x2: number; y2: number } | null {
  const w = box.xMax - box.xMin
  const h = box.yMax - box.yMin
  if (w < 40 || h < 80) return null
  // PDF Y increases upward; court Y increases downward (0 = top/server baseline, 50 = net, 100 = bottom/receiver baseline).
  const toX = (px: number) => Math.round(((px - box.xMin) / w) * 1000) / 10
  const toY = (py: number) => Math.round(((box.yMax - py) / h) * 1000) / 10
  let x1 = toX(line.x1)
  let y1 = toY(line.y1)
  let x2 = toX(line.x2)
  let y2 = toY(line.y2)
  // Shots in VolleyMetrics always go from upper half (y <= 55) toward lower half (y >= 45).
  if (y1 > y2 && y1 > 55) {
    ;[x1, y1, x2, y2] = [x2, y2, x1, y1]
  }
  return { x1, y1, x2, y2 }
}

/** Parses Page 1 metadata: team name, short code, match count, and match list. */
export function parseCoverPage(rows: TextRow[]): {
  teamName: string
  teamCode: string
  matchCount: number
  matches: MatchSummary[]
} {
  let teamName = 'Opponent'
  let teamCode = 'OPP'
  let matchCount = 0
  const matches: MatchSummary[] = []
  let inMatches = false

  for (const row of rows) {
    const joined = row.items.map((i) => i.str).join(' ')
    const focus = /Focus Team:\s*(.+)/i.exec(joined)
    if (focus) {
      teamName = focus[1]!.trim()
      continue
    }
    const countMatch = /^\((\d+)\s+Matches?\)$/i.exec(joined.trim())
    if (countMatch) {
      matchCount = Number(countMatch[1])
      continue
    }
    if (teamCode === 'OPP' && row.items.length === 1 && /^[A-Za-z0-9]{2,6}$/.test(row.items[0]!.str) && teamName !== 'Opponent') {
      teamCode = row.items[0]!.str
      continue
    }
    if (joined.includes('Opponent') && joined.includes('Portal ID') && joined.includes('Set Results')) {
      inMatches = true
      continue
    }
    if (inMatches) {
      const dateIdx = row.items.findIndex((i) => /^\d{2}\/\d{2}\/\d{4}$/.test(i.str))
      if (dateIdx === -1) {
        if (matches.length > 0) inMatches = false
        continue
      }
      const opponent = row.items.slice(0, dateIdx).map((i) => i.str).join(' ')
      const date = row.items[dateIdx]!.str
      const resultIdx = row.items.findIndex((i, idx) => idx > dateIdx && /^\d-\d$/.test(i.str))
      const result = resultIdx >= 0 ? row.items[resultIdx]!.str : ''
      const sets = resultIdx >= 0 ? row.items.slice(resultIdx + 1).map((i) => i.str).join(' ') : ''
      matches.push({ opponent, date, result, sets })
    }
  }
  return { teamName, teamCode, matchCount: matchCount || matches.length, matches }
}

/** Finds nearest value in a row to an expected x column center. */
function pickCol(row: TextRow, colX: number, maxDist = 20): string | undefined {
  let best: TextToken | undefined
  let bestDist = maxDist
  for (const item of row.items) {
    const d = Math.abs(item.x - colX)
    if (d < bestDist) {
      bestDist = d
      best = item
    }
  }
  return best?.str
}

function parsePlayerId(label: string): { jersey: string; name: string } {
  const m = /^(\d+)\s+(.+)$/.exec(label.trim())
  if (!m) return { jersey: '', name: label.trim() }
  return { jersey: m[1]!, name: m[2]!.trim() }
}

function combinePlayers(list: ScoutedPlayer[]): ScoutedPlayer[] {
  // Some VolleyMetrics reports list a player twice if they played two roles/jerseys (e.g. libero + DS).
  const byKey = new Map<string, ScoutedPlayer>()
  for (const p of list) {
    const key = `${p.jersey}|${p.name.toLowerCase()}`
    const prev = byKey.get(key)
    if (!prev) {
      byKey.set(key, p)
      continue
    }
    const att = prev.attack.attempts + p.attack.attempts
    const kills = prev.attack.kills + p.attack.kills
    const aErr = prev.attack.errors + p.attack.errors
    const aBlk = prev.attack.blocked + p.attack.blocked
    const sAtt = prev.serve.attempts + p.serve.attempts
    const sAces = prev.serve.aces + p.serve.aces
    const sErr = prev.serve.errors + p.serve.errors
    const rAtt = prev.reception.attempts + p.reception.attempts
    const rGp = prev.reception.goodPasses + p.reception.goodPasses
    const weighted = (a: number | null, aw: number, b: number | null, bw: number): number | null => {
      if (a === null && b === null) return null
      if (a === null) return b
      if (b === null) return a
      return aw + bw > 0 ? Math.round(((a * aw + b * bw) / (aw + bw)) * 1000) / 1000 : a
    }
    byKey.set(key, {
      ...prev,
      points: prev.points + p.points,
      setsPlayed: Math.max(prev.setsPlayed, p.setsPlayed),
      attack: {
        attempts: att,
        kills,
        killPct: att > 0 ? Math.round((kills / att) * 1000) / 10 : null,
        eff: att > 0 ? Math.round(((kills - aErr - aBlk) / att) * 1000) / 1000 : null,
        fbEff: weighted(prev.attack.fbEff, prev.attack.attempts, p.attack.fbEff, p.attack.attempts),
        transEff: weighted(prev.attack.transEff, prev.attack.attempts, p.attack.transEff, p.attack.attempts),
        errors: aErr,
        errorPct: att > 0 ? Math.round((aErr / att) * 1000) / 10 : null,
        blocked: aBlk,
        blockedPct: att > 0 ? Math.round((aBlk / att) * 1000) / 10 : null,
      },
      serve: {
        attempts: sAtt,
        eff: weighted(prev.serve.eff, prev.serve.attempts, p.serve.eff, p.serve.attempts),
        aces: sAces,
        errors: sErr,
        errorPct: sAtt > 0 ? Math.round((sErr / sAtt) * 1000) / 10 : null,
        pointScoringPct: weighted(prev.serve.pointScoringPct, prev.serve.attempts, p.serve.pointScoringPct, p.serve.attempts),
        oppGoodPassPct: weighted(prev.serve.oppGoodPassPct, prev.serve.attempts, p.serve.oppGoodPassPct, p.serve.attempts),
      },
      reception: {
        attempts: rAtt,
        index: weighted(prev.reception.index, prev.reception.attempts, p.reception.index, p.reception.attempts),
        goodPasses: rGp,
        goodPassPct: rAtt > 0 ? Math.round((rGp / rAtt) * 1000) / 10 : null,
        errorAndOverpassPct: weighted(prev.reception.errorAndOverpassPct, prev.reception.attempts, p.reception.errorAndOverpassPct, p.reception.attempts),
        jumpGoodPassPct: weighted(prev.reception.jumpGoodPassPct, prev.reception.attempts, p.reception.jumpGoodPassPct, p.reception.attempts),
        jumpFloatGoodPassPct: weighted(prev.reception.jumpFloatGoodPassPct, prev.reception.attempts, p.reception.jumpFloatGoodPassPct, p.reception.attempts),
        fbsoPct: weighted(prev.reception.fbsoPct, prev.reception.attempts, p.reception.fbsoPct, p.reception.attempts),
      },
      defense: {
        blocks: prev.defense.blocks + p.defense.blocks,
        digs: prev.defense.digs + p.defense.digs,
      },
    })
  }
  return [...byKey.values()]
}

/** Parses the Hitter Analysis page (Attacking + Serving + Reception + Others tables). */
export function parseHitterAnalysisPage(
  rows: TextRow[],
  teamCode: string,
): { players: ScoutedPlayer[]; totals: Partial<TeamTotals> } {
  const recHeaderIdx = rows.findIndex((r) => r.items.some((i) => i.str === 'RECEPTION') && r.items.some((i) => i.str === 'OTHERS'))
  const setterIdx = rows.findIndex((r) => r.items.some((i) => i.str === 'Setter Analysis'))
  const attackRows = rows.slice(0, recHeaderIdx > 0 ? recHeaderIdx : rows.length)
  const recRows = recHeaderIdx > 0 ? rows.slice(recHeaderIdx, setterIdx > recHeaderIdx ? setterIdx : rows.length) : []

  // Column x-positions learned from header row
  const atkHeader = attackRows.find((r) => r.items.some((i) => i.str === 'OUTSIDES') || (r.items.some((i) => i.str === 'Att') && r.items.some((i) => i.str === 'Aces')))
  const atkCols = atkHeader ? mapAttackColumns(atkHeader) : null
  const recHeader = recRows.find((r) => r.items.some((i) => i.str === 'Index') && r.items.some((i) => i.str === 'E&OP%'))
  const recCols = recHeader ? mapReceptionColumns(recHeader) : null

  const players: ScoutedPlayer[] = []
  const totals: Partial<TeamTotals> = {}

  if (atkCols) {
    let role: PlayerRole = 'OTHER'
    for (const row of attackRows) {
      const first = row.items[0]?.str ?? ''
      if (ROLES.includes(first as PlayerRole)) {
        role = first as PlayerRole
        continue
      }
      if (first === 'Points' || first === 'Games Played' || first === 'Hitter Analysis' || first === 'OPP' || first === 'Team Rotational Analysis') continue
      const isTeamRow = first === teamCode
      if (!isTeamRow && !/^\d+\s+/.test(first)) continue

      const points = parseNum(pickCol(row, atkCols.points)) ?? 0
      const setsPlayed = parseNum(pickCol(row, atkCols.gp)) ?? 0
      const attempts = parseNum(pickCol(row, atkCols.att)) ?? 0
      const kills = parseNum(pickCol(row, atkCols.ks)) ?? 0
      const killPct = parseNum(pickCol(row, atkCols.ksPct))
      const eff = parseNum(pickCol(row, atkCols.eff))
      const fbEff = parseNum(pickCol(row, atkCols.fbEff))
      const transEff = parseNum(pickCol(row, atkCols.tEff))
      const errors = parseNum(pickCol(row, atkCols.es)) ?? 0
      const errorPct = parseNum(pickCol(row, atkCols.esPct))
      const blocked = parseNum(pickCol(row, atkCols.bs)) ?? 0
      const blockedPct = parseNum(pickCol(row, atkCols.bsPct))
      const sAtt = parseNum(pickCol(row, atkCols.sAtt)) ?? 0
      const sEff = parseNum(pickCol(row, atkCols.sEff))
      const aces = parseNum(pickCol(row, atkCols.aces)) ?? 0
      const sErr = parseNum(pickCol(row, atkCols.sEs)) ?? 0
      const sErrPct = parseNum(pickCol(row, atkCols.sEsPct))
      const psPct = parseNum(pickCol(row, atkCols.psPct))
      const oppR = parseNum(pickCol(row, atkCols.oppR))

      if (isTeamRow) {
        totals.setsPlayed = setsPlayed
        totals.attackAttempts = attempts
        totals.kills = kills
        totals.killPct = killPct
        totals.attackEff = eff
        totals.fbEff = fbEff
        totals.transEff = transEff
        totals.attackErrorPct = errorPct
        totals.blockedPct = blockedPct
        totals.serveAttempts = sAtt
        totals.aces = aces
        totals.serveErrorPct = sErrPct
        totals.pointScoringPct = psPct
        totals.oppGoodPassPct = oppR
        continue
      }

      const { jersey, name } = parsePlayerId(first)
      players.push({
        id: `${jersey}-${name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${players.length}`,
        jersey,
        name,
        role,
        points,
        setsPlayed,
        attack: { attempts, kills, killPct, eff, fbEff, transEff, errors, errorPct, blocked, blockedPct },
        serve: { attempts: sAtt, eff: sEff, aces, errors: sErr, errorPct: sErrPct, pointScoringPct: psPct, oppGoodPassPct: oppR },
        reception: {
          attempts: 0,
          index: null,
          goodPasses: 0,
          goodPassPct: null,
          errorAndOverpassPct: null,
          jumpGoodPassPct: null,
          jumpFloatGoodPassPct: null,
          fbsoPct: null,
        },
        defense: { blocks: 0, digs: 0 },
      })
    }
  }

  if (recCols) {
    // Match reception rows in order to handle duplicate player entries cleanly
    const matchedIndices = new Set<number>()
    for (const row of recRows) {
      const first = row.items[0]?.str ?? ''
      if (ROLES.includes(first as PlayerRole) || first === 'Points' || first === 'Games Played' || first === 'OPP') continue
      const isTeamRow = first === teamCode
      if (!isTeamRow && !/^\d+\s+/.test(first)) continue

      const rAtt = parseNum(pickCol(row, recCols.att)) ?? 0
      const index = parseNum(pickCol(row, recCols.index))
      const goodPasses = parseNum(pickCol(row, recCols.gp)) ?? 0
      const goodPassPct = parseNum(pickCol(row, recCols.gpPct))
      const errorAndOverpassPct = parseNum(pickCol(row, recCols.eopPct))
      const jumpGoodPassPct = parseNum(pickCol(row, recCols.jump))
      const jumpFloatGoodPassPct = parseNum(pickCol(row, recCols.jf))
      const fbsoPct = parseNum(pickCol(row, recCols.fbso))
      const blocks = parseNum(pickCol(row, recCols.bs)) ?? 0
      const digs = parseNum(pickCol(row, recCols.digs)) ?? 0

      if (isTeamRow) {
        totals.receptionAttempts = rAtt
        totals.passIndex = index
        totals.goodPassPct = goodPassPct
        totals.errorAndOverpassPct = errorAndOverpassPct
        totals.jumpGoodPassPct = jumpGoodPassPct
        totals.jumpFloatGoodPassPct = jumpFloatGoodPassPct
        continue
      }

      const { jersey, name } = parsePlayerId(first)
      const pIdx = players.findIndex((p, idx) => !matchedIndices.has(idx) && p.jersey === jersey && p.name === name)
      if (pIdx >= 0) {
        matchedIndices.add(pIdx)
        players[pIdx]!.reception = {
          attempts: rAtt,
          index,
          goodPasses,
          goodPassPct,
          errorAndOverpassPct,
          jumpGoodPassPct,
          jumpFloatGoodPassPct,
          fbsoPct,
        }
        players[pIdx]!.defense = { blocks, digs }
      }
    }
  }

  return { players: combinePlayers(players), totals }
}

function mapAttackColumns(header: TextRow) {
  const findAll = (s: string) => header.items.filter((i) => i.str === s).map((i) => i.x)
  const atts = findAll('Att')
  const effs = findAll('Eff')
  const ess = findAll('Es')
  const esPcts = findAll('Es%')
  const one = (s: string, fallback: number) => header.items.find((i) => i.str === s)?.x ?? fallback
  return {
    points: one('Points', 71),
    gp: one('GP', 100),
    att: atts[0] ?? 156,
    ks: one('Ks', 178),
    ksPct: one('Ks%', 198),
    eff: effs[0] ?? 228,
    fbEff: one('FB Eff', 250),
    tEff: one('T Eff', 281),
    es: ess[0] ?? 336,
    esPct: esPcts[0] ?? 356,
    bs: one('Bs', 382),
    bsPct: one('Bs%', 400),
    sAtt: atts[1] ?? 425,
    sEff: effs[1] ?? 451,
    aces: one('Aces', 473),
    sEs: ess[1] ?? 497,
    sEsPct: esPcts[1] ?? 517,
    psPct: one('PS%', 544),
    oppR: one('OppR', 569),
  }
}

function mapReceptionColumns(header: TextRow) {
  const gps = header.items.filter((i) => i.str === 'GP').map((i) => i.x)
  const gpPcts = header.items.filter((i) => i.str === 'GP%').map((i) => i.x)
  const one = (s: string, fallback: number) => header.items.find((i) => i.str === s)?.x ?? fallback
  return {
    att: one('Att', 152),
    index: one('Index', 171),
    gp: gps[1] ?? gps[0] ?? 197,
    gpPct: gpPcts[1] ?? gpPcts[0] ?? 216,
    eopPct: one('E&OP%', 242),
    jump: one('Jump', 278),
    jf: one('JF', 310),
    fbso: one('FBSO%', 331),
    bs: one('Bs', 367),
    digs: one('Digs', 438),
  }
}

/** Parses SCORING BY ROTATION table on Page 77. */
export function parseScoringByRotation(
  rows: TextRow[],
  teamCode: string,
): { rotations: RotationRow[]; fbsoPct: number | null; soPct: number | null; pointDiff: number } {
  const startIdx = rows.findIndex((r) => r.items.some((i) => i.str === 'SCORING BY ROTATION'))
  const rotations: RotationRow[] = ([1, 2, 3, 4, 5, 6] as const).map((r) => ({
    rotation: r,
    fbsoPct: null,
    soPct: null,
    modSoPct: null,
    earnedSoPct: null,
    fbpsPct: null,
    psPct: null,
    pointDiff: 0,
    fbsoAttempts: null,
    fbsoEff: null,
    transAttempts: null,
    transEff: null,
    dumpPct: null,
    dumpEff: null,
  }))
  if (startIdx < 0) return { rotations, fbsoPct: null, soPct: null, pointDiff: 0 }

  let fbsoPct: number | null = null
  let soPct: number | null = null
  let pointDiff = 0
  let inTeamBlock = false
  let colXs: number[] = []
  let totX = 418

  for (let i = startIdx + 1; i < rows.length; i++) {
    const row = rows[i]!
    const first = row.items[0]?.str ?? ''
    if (first === teamCode || (row.items.some((t) => t.str === 'R1') && !inTeamBlock && first !== 'OPPS')) {
      inTeamBlock = true
      colXs = ['R1', 'R2', 'R3', 'R4', 'R5', 'R6'].map((label) => row.items.find((t) => t.str === label)?.x ?? 0)
      totX = row.items.find((t) => t.str === 'TOT')?.x ?? 418
      continue
    }
    if (first === 'OPPS') break
    if (!inTeamBlock || colXs.some((x) => x === 0)) continue

    const vals = colXs.map((x) => parseNum(pickCol(row, x, 18)))
    const tot = parseNum(pickCol(row, totX, 18))
    if (first === 'FBSO') {
      vals.forEach((v, idx) => { rotations[idx]!.fbsoPct = v })
      fbsoPct = tot
    } else if (first === 'SO') {
      vals.forEach((v, idx) => { rotations[idx]!.soPct = v })
      soPct = tot
    } else if (first === 'ModSO') {
      vals.forEach((v, idx) => { rotations[idx]!.modSoPct = v })
    } else if (first === 'ErndSO') {
      vals.forEach((v, idx) => { rotations[idx]!.earnedSoPct = v })
    } else if (first === 'FBPS') {
      vals.forEach((v, idx) => { rotations[idx]!.fbpsPct = v })
    } else if (first === 'PS') {
      vals.forEach((v, idx) => { rotations[idx]!.psPct = v })
    } else if (first === 'Pts DIFF') {
      vals.forEach((v, idx) => { rotations[idx]!.pointDiff = v ?? 0 })
      pointDiff = tot ?? 0
    }
  }
  return { rotations, fbsoPct, soPct, pointDiff }
}

/** Parses Basic Stats for the Conference page (Page 75). */
export function parseConferencePage(rows: TextRow[]): ConferenceRow[] {
  const atkIdx = rows.findIndex((r) => r.items.some((i) => i.str === 'Attacking'))
  const passIdx = rows.findIndex((r) => r.items.some((i) => i.str === 'Passing and FBSO%'))
  if (atkIdx < 0) return []

  const byTeam = new Map<string, ConferenceRow>()
  const atkRows = rows.slice(atkIdx + 1, passIdx > atkIdx ? passIdx : rows.length)
  const atkHeader = atkRows.find((r) => r.items.some((i) => i.str === 'Kill %') && r.items.some((i) => i.str === 'Efficiency'))
  if (atkHeader) {
    const col = (s: string, fb: number) => atkHeader.items.find((i) => i.str === s)?.x ?? fb
    const c = {
      killPct: col('Kill %', 298),
      eff: col('Efficiency', 339),
      fbEff: col('FB Eff', 385),
      transEff: col('Trans Eff', 426),
      errorPct: col('Error %', 475),
      blockedPct: col('Blocked %', 525),
    }
    for (const row of atkRows) {
      if (row === atkHeader) continue
      const first = row.items[0]?.str ?? ''
      if (!first || first === 'Team') continue
      const killPct = parseNum(pickCol(row, c.killPct, 25))
      const eff = parseNum(pickCol(row, c.eff, 25))
      if (killPct === null && eff === null) continue
      byTeam.set(first, {
        team: first,
        killPct,
        eff,
        fbEff: parseNum(pickCol(row, c.fbEff, 25)),
        transEff: parseNum(pickCol(row, c.transEff, 25)),
        errorPct: parseNum(pickCol(row, c.errorPct, 25)),
        blockedPct: parseNum(pickCol(row, c.blockedPct, 25)),
        passIndex: null,
        goodPassPct: null,
        errorAndOverpassPct: null,
        jumpGpPct: null,
        jumpFloatGpPct: null,
        oppGoodPassPct: null,
        fbsoPct: null,
      })
    }
  }

  if (passIdx >= 0) {
    const keysIdx = rows.findIndex((r, idx) => idx > passIdx && r.items.some((i) => i.str === 'Keys Table'))
    const passRows = rows.slice(passIdx + 1, keysIdx > passIdx ? keysIdx : rows.length)
    const passHeader = passRows.find((r) => r.items.some((i) => i.str === 'Index') && r.items.some((i) => i.str === 'FBSO%'))
    if (passHeader) {
      const col = (s: string, fb: number) => passHeader.items.find((i) => i.str === s)?.x ?? fb
      const c = {
        index: col('Index', 238),
        gpPct: col('Good Pass %', 274),
        eopPct: col('E/Opass %', 330),
        jumpGp: col('GP% Jump', 385),
        jfGp: col('GP% Jump Float', 442),
        oppGp: col('Opp GP%', 505),
        fbso: col('FBSO%', 548),
      }
      for (const row of passRows) {
        if (row === passHeader) continue
        const first = row.items[0]?.str ?? ''
        const existing = byTeam.get(first)
        if (!existing) continue
        existing.passIndex = parseNum(pickCol(row, c.index, 25))
        existing.goodPassPct = parseNum(pickCol(row, c.gpPct, 25))
        existing.errorAndOverpassPct = parseNum(pickCol(row, c.eopPct, 25))
        existing.jumpGpPct = parseNum(pickCol(row, c.jumpGp, 28))
        existing.jumpFloatGpPct = parseNum(pickCol(row, c.jfGp, 32))
        existing.oppGoodPassPct = parseNum(pickCol(row, c.oppGp, 25))
        existing.fbsoPct = parseNum(pickCol(row, c.fbso, 25))
      }
    }
  }
  return [...byTeam.values()]
}

/** Extracts court boxes and colored shot vectors from a pdf.js operator list using full CTM tracking. */
function extractCourtVectors(
  ops: { fnArray: number[]; argsArray: unknown[] },
  OPS: Record<string, number>,
): { boxes: RectBox[]; lines: RawLine[] } {
  const boxes: RectBox[] = []
  const lines: RawLine[] = []
  const dots = new Map<string, Array<[number, number]>>()
  // 2D affine matrix [a, b, c, d, e, f]
  let ctm: [number, number, number, number, number, number] = [1, 0, 0, 1, 0, 0]
  const stack: Array<{ ctm: [number, number, number, number, number, number]; fill: string; stroke: string }> = []
  let fill = '#000000'
  let stroke = '#000000'

  const mul = (
    m1: [number, number, number, number, number, number],
    m2: [number, number, number, number, number, number],
  ): [number, number, number, number, number, number] => [
    m1[0] * m2[0] + m1[2] * m2[1],
    m1[1] * m2[0] + m1[3] * m2[1],
    m1[0] * m2[2] + m1[2] * m2[3],
    m1[1] * m2[2] + m1[3] * m2[3],
    m1[0] * m2[4] + m1[2] * m2[5] + m1[4],
    m1[1] * m2[4] + m1[3] * m2[5] + m1[5],
  ]

  const applyPt = (x: number, y: number): [number, number] => [
    ctm[0] * x + ctm[2] * y + ctm[4],
    ctm[1] * x + ctm[3] * y + ctm[5],
  ]

  for (let i = 0; i < ops.fnArray.length; i++) {
    const fn = ops.fnArray[i]!
    const args = ops.argsArray[i] as unknown[]
    if (fn === OPS.save) {
      stack.push({ ctm: [...ctm], fill, stroke })
    } else if (fn === OPS.restore) {
      const prev = stack.pop()
      if (prev) {
        ctm = prev.ctm
        fill = prev.fill
        stroke = prev.stroke
      }
    } else if (fn === OPS.transform) {
      ctm = mul(ctm, args as [number, number, number, number, number, number])
    } else if (fn === OPS.setFillRGBColor) {
      if (typeof args[0] === 'string') fill = args[0].toLowerCase()
    } else if (fn === OPS.setStrokeRGBColor) {
      if (typeof args[0] === 'string') stroke = args[0].toLowerCase()
    } else if (fn === OPS.constructPath) {
      const op = args[0] as number
      const pathArr = args[1] as ArrayLike<ArrayLike<number>> | undefined
      const minMax = args[2] as ArrayLike<number> | undefined
      // Court background rectangle: fill === '#fdf5e6' (oldlace) and fillStroke (24) or fill (22)
      if (fill === '#fdf5e6' && (op === OPS.fillStroke || op === OPS.fill) && minMax && minMax.length >= 4) {
        const [ax, ay] = applyPt(minMax[0]!, minMax[1]!)
        const [bx, by] = applyPt(minMax[2]!, minMax[3]!)
        const xMin = Math.min(ax, bx)
        const xMax = Math.max(ax, bx)
        const yMin = Math.min(ay, by)
        const yMax = Math.max(ay, by)
        const w = xMax - xMin
        const h = yMax - yMin
        if (w >= 60 && h >= 120 && h / w > 1.5 && h / w < 2.4) {
          boxes.push({ xMin, yMin, xMax, yMax })
        }
      } else if (op === OPS.fill && minMax && minMax.length >= 4 && minMax[2]! - minMax[0]! < 9 && minMax[3]! - minMax[1]! < 9) {
        const at = applyPt((minMax[0]! + minMax[2]!) / 2, (minMax[1]! + minMax[3]!) / 2)
        dots.set(fill, [...(dots.get(fill) ?? []), at])
      } else if (op === OPS.stroke && pathArr && pathArr[0]) {
        const pts = pathArr[0]
        // Straight segment: [0 (moveTo), x1, y1, 1 (lineTo), x2, y2]
        if (pts.length === 6 && pts[0] === 0 && pts[3] === 1) {
          if (classifyColor(stroke)) {
            const [x1, y1] = applyPt(pts[1]!, pts[2]!)
            const [x2, y2] = applyPt(pts[4]!, pts[5]!)
            // Ignore tiny tick marks or pure horizontal court lines
            const dist = Math.hypot(x2 - x1, y2 - y1)
            if (dist >= 8) lines.push({ x1, y1, x2, y2, color: stroke, dot: false })
          }
        }
      }
    }
  }
  for (const line of lines) {
    line.dot = (dots.get(line.color) ?? []).some(([x, y]) => [[line.x1, line.y1], [line.x2, line.y2]].some(([lx, ly]) => Math.hypot(x - lx!, y - ly!) < 0.5))
  }
  return { boxes, lines }
}

function assignLineToBox(line: RawLine, boxes: RectBox[]): number {
  let bestIdx = -1
  let bestScore = Infinity
  for (let i = 0; i < boxes.length; i++) {
    const b = boxes[i]!
    const padX = (b.xMax - b.xMin) * 0.25
    const padY = (b.yMax - b.yMin) * 0.2
    const in1 = line.x1 >= b.xMin - padX && line.x1 <= b.xMax + padX && line.y1 >= b.yMin - padY && line.y1 <= b.yMax + padY
    const in2 = line.x2 >= b.xMin - padX && line.x2 <= b.xMax + padX && line.y2 >= b.yMin - padY && line.y2 <= b.yMax + padY
    if (!in1 || !in2) continue
    const cx = (b.xMin + b.xMax) / 2
    const cy = (b.yMin + b.yMax) / 2
    const score = Math.hypot((line.x1 + line.x2) / 2 - cx, (line.y1 + line.y2) / 2 - cy)
    if (score < bestScore) {
      bestScore = score
      bestIdx = i
    }
  }
  return bestIdx
}

/** Finds text tokens sitting just above a court box (used for Set Type, Server Name, Serve Type, Rotation). */
function labelsAboveBox(tokens: TextToken[], box: RectBox, heightAbove = 55): TextToken[] {
  const padX = 24
  return tokens
    .filter((t) => t.x >= box.xMin - padX && t.x <= box.xMax + padX && t.y >= box.yMax - 6 && t.y <= box.yMax + heightAbove)
    .sort((a, b) => b.y - a.y || a.x - b.x)
}

/** Finds text tokens sitting inside the top half of a box (for Rotation labels on Pages 73–74). */
function tokensNearBox(tokens: TextToken[], box: RectBox): TextToken[] {
  return tokens
    .filter((t) => t.x >= box.xMin - 20 && t.x <= box.xMax + 45 && t.y >= box.yMin - 15 && t.y <= box.yMax + 95)
    .sort((a, b) => b.y - a.y || a.x - b.x)
}

const PAGE_TITLES = new Set([
  'Team Attacking Summary',
  'All Attacks',
  'First Ball Side Out Attacks',
  'Transition Phase Attacks',
])

function extractSetLabel(tokens: TextToken[], box: RectBox): { name: string; attempts: number; eff: number | null } {
  const above = labelsAboveBox(tokens, box, 45)
  const attToken = above.find((t) => t.str.includes('Attempts'))
  const effToken = above.find((t) => t.str.includes('Efficiency'))
  const splitX = attToken ? attToken.x - 4 : box.xMin + 50
  const nameTokens = above.filter(
    (t) =>
      !PAGE_TITLES.has(t.str) &&
      !t.str.includes('Attempts') &&
      !t.str.includes('Efficiency') &&
      !/^[l\s]+$/.test(t.str) &&
      t.x < splitX,
  )
  const name = nameTokens.map((t) => t.str).join(' ').trim() || 'Other'
  const numTokens = above
    .filter((t) => t.x >= splitX && /^[-−]?\d+(\.\d+)?$/.test(t.str))
    .sort((a, b) => a.x - b.x)
  let attempts = 0
  let eff: number | null = null
  if (numTokens.length >= 2) {
    const intTok = numTokens.find((t) => /^\d+$/.test(t.str))
    const decTok = numTokens.find((t) => t !== intTok && /[-−]?\d*\.\d+/.test(t.str))
    if (intTok) attempts = parseNum(intTok.str) ?? 0
    if (decTok) eff = parseNum(decTok.str)
  } else if (attToken && numTokens[0]) {
    attempts = parseNum(numTokens[0].str) ?? 0
  } else if (effToken && numTokens[0]) {
    eff = parseNum(numTokens[0].str)
  }
  return { name, attempts, eff }
}

function extractServeBoxMeta(tokens: TextToken[], box: RectBox): ServeBreakdown {
  const above = labelsAboveBox(tokens, box, 65)
  const serveTypeToken = above.find((t) => /Float|Spin/i.test(t.str))
  const serveType = serveTypeToken?.str.trim() ?? 'Serve'
  const playerTokens = above.filter(
    (t) =>
      t !== serveTypeToken &&
      !/^(Avg|Speed|Serves|Ace|Error|Opass|PS|Medium|Fast|Slow|\d+%?)$/i.test(t.str) &&
      t.y > (serveTypeToken ? serveTypeToken.y + 4 : box.yMax + 25),
  )
  const player = playerTokens.map((t) => t.str).join(' ').replace(/−/g, '-').trim() || 'Team'

  // Stats sit immediately to the right of the court box
  const right = tokens
    .filter((t) => t.x >= box.xMax - 2 && t.x <= box.xMax + 42 && t.y >= box.yMin && t.y <= box.yMax + 35)
    .sort((a, b) => b.y - a.y)
  const after = (label: string) => {
    const idx = right.findIndex((t) => t.str === label)
    return idx >= 0 ? right[idx + 1]?.str : undefined
  }
  return {
    player,
    serveType,
    speed: after('Speed') ?? '',
    attempts: parseNum(after('Serves')) ?? 0,
    acePct: parseNum(after('Ace')),
    errorPct: parseNum(after('Error')),
    overpassPct: parseNum(after('Opass')),
    psPct: parseNum(after('PS %') ?? after('PS')),
  }
}

/** Parses an entire VolleyMetrics Full Tactical Report PDF in the browser (or Node in tests). */
export async function parseVolleyMetricsPdf(buffer: ArrayBuffer, fileName: string): Promise<ScoutingReport> {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs')
  // Configure worker cleanly for browser builds (including iPad Safari) while staying compatible with Vite bundling
  if (typeof window !== 'undefined' && !pdfjs.GlobalWorkerOptions.workerSrc) {
    const workerMod = await import('pdfjs-dist/legacy/build/pdf.worker.min.mjs?url')
    pdfjs.GlobalWorkerOptions.workerSrc = workerMod.default
  }

  const loadingTask = pdfjs.getDocument({ data: new Uint8Array(buffer), useSystemFonts: true, verbosity: 0 })
  const doc = await loadingTask.promise
  if (doc.numPages < 5) {
    throw new Error('This PDF does not look like a VolleyMetrics Full Tactical Report.')
  }

  const getTokens = async (pno: number): Promise<TextToken[]> => {
    const page = await doc.getPage(pno)
    const tc = await page.getTextContent()
    const out: TextToken[] = []
    for (const item of tc.items) {
      if ('str' in item && typeof item.str === 'string' && item.str.trim().length > 0) {
        out.push({ str: item.str.trim(), x: item.transform[4]!, y: item.transform[5]! })
      }
    }
    return out
  }

  // 1. Cover page (Page 1)
  const coverTokens = await getTokens(1)
  const cover = parseCoverPage(groupRows(coverTokens))
  if (cover.teamName === 'Opponent' && cover.matches.length === 0) {
    throw new Error('Could not find a VolleyMetrics Focus Team on page 1. Make sure you exported a Full Tactical PDF from Reports.')
  }

  let players: ScoutedPlayer[] = []
  let totalsPartial: Partial<TeamTotals> = {}
  let rotations: RotationRow[] = ([1, 2, 3, 4, 5, 6] as const).map((r) => ({
    rotation: r, fbsoPct: null, soPct: null, modSoPct: null, earnedSoPct: null, fbpsPct: null, psPct: null, pointDiff: 0,
    fbsoAttempts: null, fbsoEff: null, transAttempts: null, transEff: null, dumpPct: null, dumpEff: null,
  }))
  let rotFbsoPct: number | null = null
  let rotSoPct: number | null = null
  let rotPointDiff = 0
  let conference: ConferenceRow[] = []
  const setTypes: SetTypeSummary[] = []
  const serveBreakdowns: ServeBreakdown[] = []
  const shots: CourtShot[] = []

  // Track which page starts Directional Summary and Serving Analysis
  let inServingAnalysis = false

  for (let pno = 2; pno <= doc.numPages; pno++) {
    const tokens = await getTokens(pno)
    if (tokens.length === 0) continue
    const rows = groupRows(tokens)
    const headText = rows.slice(0, 4).map((r) => r.items.map((i) => i.str).join(' ')).join(' | ')

    // Conference stats table
    if (headText.includes('Basic Stats for the Conference')) {
      conference = parseConferencePage(rows)
      continue
    }

    // Hitter & Reception Analysis summary tables
    if (headText.includes('Hitter Analysis')) {
      const parsed = parseHitterAnalysisPage(rows, cover.teamCode)
      players = parsed.players
      totalsPartial = parsed.totals
      continue
    }

    // Scoring by Rotation table
    if (rows.some((r) => r.items.some((i) => i.str === 'SCORING BY ROTATION'))) {
      const parsed = parseScoringByRotation(rows, cover.teamCode)
      for (let i = 0; i < 6; i++) {
        const prev = rotations[i]!
        const next = parsed.rotations[i]!
        rotations[i] = {
          ...prev,
          fbsoPct: next.fbsoPct,
          soPct: next.soPct,
          modSoPct: next.modSoPct,
          earnedSoPct: next.earnedSoPct,
          fbpsPct: next.fbpsPct,
          psPct: next.psPct,
          pointDiff: next.pointDiff,
        }
      }
      rotFbsoPct = parsed.fbsoPct
      rotSoPct = parsed.soPct
      rotPointDiff = parsed.pointDiff
      continue
    }

    // Team Attacking Summary (Set types + Team aggregate attack shots)
    if (headText.includes('Team Attacking Summary')) {
      const page = await doc.getPage(pno)
      const ops = await page.getOperatorList()
      const { boxes, lines } = extractCourtVectors(ops, pdfjs.OPS)
      const metas = boxes.map((b) => extractSetLabel(tokens, b))
      for (const m of metas) {
        if (m.attempts > 0) setTypes.push(m)
      }
      for (const line of lines) {
        const bIdx = assignLineToBox(line, boxes)
        if (bIdx < 0) continue
        const norm = normalizeShotToCourt(line, boxes[bIdx]!)
        const outcome = classifyColor(line.color)
        if (!norm || !outcome) continue
        shots.push({
          skill: 'attack',
          player: 'Team',
          category: metas[bIdx]!.name,
          phase: 'all',
          rotation: null,
          ...norm,
          outcome,
          ...(line.dot ? {} : { guess: true as const }),
        })
      }
      continue
    }

    // Serving Analysis (1 or more pages until Setter Focus begins)
    if (headText.includes('Serving Analysis')) {
      inServingAnalysis = true
    } else if (headText.includes('Setter Focus') || headText.includes('Setter Analysis') || headText.includes('Zone Chart')) {
      inServingAnalysis = false
    }

    if (inServingAnalysis) {
      const page = await doc.getPage(pno)
      const ops = await page.getOperatorList()
      const { boxes, lines } = extractCourtVectors(ops, pdfjs.OPS)
      if (boxes.length > 0) {
        const metas = boxes.map((b) => extractServeBoxMeta(tokens, b))
        for (const m of metas) {
          if (m.attempts > 0) serveBreakdowns.push(m)
        }
        for (const line of lines) {
          const bIdx = assignLineToBox(line, boxes)
          if (bIdx < 0) continue
          const norm = normalizeShotToCourt(line, boxes[bIdx]!)
          const outcome = classifyColor(line.color, 'serve')
          if (!norm || !outcome) continue
          shots.push({
            skill: 'serve',
            player: metas[bIdx]!.player,
            category: metas[bIdx]!.serveType,
            phase: 'all',
            rotation: null,
            ...norm,
            outcome,
          })
        }
      }
      continue
    }

    // Team Rotational Analysis (FBSO by Rotation / Transition by Rotation)
    if (headText.includes('Team Rotational Analysis') && (headText.includes('FBSO by Rotation') || headText.includes('Transition by Rotation'))) {
      const isFbso = headText.includes('FBSO by Rotation')
      const phase: ShotPhase = isFbso ? 'fbso' : 'transition'
      const page = await doc.getPage(pno)
      const ops = await page.getOperatorList()
      const { boxes, lines } = extractCourtVectors(ops, pdfjs.OPS)

      const boxRotations: Array<number | null> = boxes.map((box) => {
        const near = tokensNearBox(tokens, box)
        const rotIdx = near.findIndex((t) => t.str === 'Rotation')
        if (rotIdx < 0) return null
        const rotToken = near[rotIdx]!
        // Rotation number sits directly below "Rotation"
        const numTok = near.find((t) => /^[1-6]$/.test(t.str) && Math.abs(t.x - rotToken.x) < 25 && t.y < rotToken.y && rotToken.y - t.y < 30)
        const rot = numTok ? Number(numTok.str) : null
        if (rot && rot >= 1 && rot <= 6) {
          const attTok = near.find((t) => t.str === 'Attempts')
          const effTok = near.find((t) => t.str === 'Efficiency')
          const attVal = attTok ? near.find((t) => /^\d+$/.test(t.str) && Math.abs(t.x - attTok.x) < 25 && t.y < attTok.y && attTok.y - t.y < 25) : null
          const effVal = effTok ? near.find((t) => /^[-−]?\d*\.\d+$/.test(t.str) && Math.abs(t.x - effTok.x) < 25 && t.y < effTok.y && effTok.y - t.y < 25) : null
          const entry = rotations[rot - 1]!
          if (isFbso) {
            entry.fbsoAttempts = parseNum(attVal?.str)
            entry.fbsoEff = parseNum(effVal?.str)
            // In front-row rotations (4, 5, 6), the setter dump percentage sits in the top-left corner inside the upper box
            if (rot >= 4) {
              const dumpPctTok = near.find((t) => /^\d+\s*%$/.test(t.str) && t.x < box.xMin + 40 && t.y >= box.yMax - 35 && t.y <= box.yMax + 5)
              const dumpEffTok = near.find((t) => /^Eff:\s*[-−]?\d*\.\d+$/.test(t.str) && t.x < box.xMin + 50 && t.y >= box.yMax - 45 && t.y <= box.yMax)
              if (dumpPctTok) entry.dumpPct = parseNum(dumpPctTok.str)
              if (dumpEffTok) entry.dumpEff = parseNum(dumpEffTok.str.replace(/^Eff:\s*/i, ''))
            }
          } else {
            entry.transAttempts = parseNum(attVal?.str)
            entry.transEff = parseNum(effVal?.str)
          }
        }
        return rot
      })

      for (const line of lines) {
        const bIdx = assignLineToBox(line, boxes)
        if (bIdx < 0) continue
        const rot = boxRotations[bIdx]
        if (!rot) continue
        const norm = normalizeShotToCourt(line, boxes[bIdx]!)
        const outcome = classifyColor(line.color)
        if (!norm || !outcome) continue
        shots.push({
          skill: 'attack',
          player: 'Team',
          category: `Rotation ${rot}`,
          phase,
          rotation: rot,
          ...norm,
          outcome,
          ...(line.dot ? {} : { guess: true as const }),
        })
      }
      continue
    }

    // Individual Player Directional Summary pages (All Attacks / First Ball Side Out Attacks / Transition Phase Attacks)
    const isPlayerAttacks =
      headText.includes('All Attacks') ||
      headText.includes('First Ball Side Out Attacks') ||
      headText.includes('Transition Phase Attacks')
    if (isPlayerAttacks && !headText.includes('Team Rotational Analysis')) {
      const phase: ShotPhase = headText.includes('First Ball Side Out')
        ? 'fbso'
        : headText.includes('Transition Phase')
          ? 'transition'
          : 'all'
      // Player name sits at top-right (row 0)
      const playerName = rows[0]?.items.map((i) => i.str).join(' ').replace(/−/g, '-').trim() || 'Player'
      const page = await doc.getPage(pno)
      const ops = await page.getOperatorList()
      const { boxes, lines } = extractCourtVectors(ops, pdfjs.OPS)
      const metas = boxes.map((b) => extractSetLabel(tokens, b))

      for (const line of lines) {
        const bIdx = assignLineToBox(line, boxes)
        if (bIdx < 0) continue
        const norm = normalizeShotToCourt(line, boxes[bIdx]!)
        const outcome = classifyColor(line.color)
        if (!norm || !outcome) continue
        shots.push({
          skill: 'attack',
          player: playerName,
          category: metas[bIdx]!.name,
          phase,
          rotation: null,
          ...norm,
          outcome,
          ...(line.dot ? {} : { guess: true as const }),
        })
      }
    }
  }

  const totals: TeamTotals = {
    setsPlayed: totalsPartial.setsPlayed ?? 0,
    attackAttempts: totalsPartial.attackAttempts ?? 0,
    kills: totalsPartial.kills ?? 0,
    killPct: totalsPartial.killPct ?? null,
    attackEff: totalsPartial.attackEff ?? null,
    fbEff: totalsPartial.fbEff ?? null,
    transEff: totalsPartial.transEff ?? null,
    attackErrorPct: totalsPartial.attackErrorPct ?? null,
    blockedPct: totalsPartial.blockedPct ?? null,
    serveAttempts: totalsPartial.serveAttempts ?? 0,
    aces: totalsPartial.aces ?? 0,
    serveErrorPct: totalsPartial.serveErrorPct ?? null,
    pointScoringPct: totalsPartial.pointScoringPct ?? null,
    oppGoodPassPct: totalsPartial.oppGoodPassPct ?? null,
    receptionAttempts: totalsPartial.receptionAttempts ?? 0,
    passIndex: totalsPartial.passIndex ?? null,
    goodPassPct: totalsPartial.goodPassPct ?? null,
    errorAndOverpassPct: totalsPartial.errorAndOverpassPct ?? null,
    jumpGoodPassPct: totalsPartial.jumpGoodPassPct ?? null,
    jumpFloatGoodPassPct: totalsPartial.jumpFloatGoodPassPct ?? null,
    fbsoPct: rotFbsoPct,
    soPct: rotSoPct,
    pointDiff: rotPointDiff,
  }

  const now = new Date().toISOString()
  const slug = cover.teamCode.toLowerCase().replace(/[^a-z0-9]+/g, '-') || 'opponent'
  return {
    id: `scout-${slug}`,
    teamName: cover.teamName,
    teamCode: cover.teamCode,
    matchCount: cover.matchCount,
    fileName,
    importedAt: now,
    updatedAt: now,
    matches: cover.matches,
    totals,
    players,
    rotations,
    setTypes,
    serveBreakdowns,
    conference,
    shots,
    notes: [],
  }
}
