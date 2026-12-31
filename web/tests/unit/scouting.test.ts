import 'fake-indexeddb/auto'
import { describe, expect, it } from 'vitest'
import { buildHighlights, computeZoneSummary, fmtEff } from '../../src/scouting/insights'
import {
  classifyColor,
  groupRows,
  normalizeShotToCourt,
  parseCoverPage,
  parseNum,
  parseScoringByRotation,
} from '../../src/scouting/pdfParser'
import type { CourtShot, ScoutingReport } from '../../src/scouting/types'
import { DexiePracticeRepository } from '../../src/storage/dexieRepository'

const syntheticReport = (): ScoutingReport => ({
  id: 'scout-demo',
  teamName: 'Northside College',
  teamCode: 'NSC',
  matchCount: 10,
  fileName: 'demo-tactical.pdf',
  importedAt: '2026-01-10T00:00:00.000Z',
  updatedAt: '2026-01-10T00:00:00.000Z',
  matches: [{ opponent: 'East Tech', date: '01/05/2026', result: '3-1', sets: '(25-20)' }],
  totals: {
    setsPlayed: 36,
    attackAttempts: 1000,
    kills: 400,
    killPct: 40,
    attackEff: 0.24,
    fbEff: 0.25,
    transEff: 0.23,
    attackErrorPct: 10,
    blockedPct: 6,
    serveAttempts: 800,
    aces: 50,
    serveErrorPct: 14,
    pointScoringPct: 38,
    oppGoodPassPct: 44,
    receptionAttempts: 700,
    passIndex: 2.3,
    goodPassPct: 54,
    errorAndOverpassPct: 11,
    jumpGoodPassPct: 44,
    jumpFloatGoodPassPct: 60,
    fbsoPct: 44,
    soPct: 60,
    pointDiff: -12,
  },
  players: [
    {
      id: 'p1',
      jersey: '10',
      name: 'Alpha',
      role: 'OUTSIDES',
      points: 120,
      setsPlayed: 36,
      attack: { attempts: 300, kills: 130, killPct: 43.3, eff: 0.29, fbEff: 0.3, transEff: 0.28, errors: 25, errorPct: 8.3, blocked: 18, blockedPct: 6 },
      serve: { attempts: 150, eff: -0.05, aces: 20, errors: 20, errorPct: 13.3, pointScoringPct: 44, oppGoodPassPct: 40 },
      reception: { attempts: 180, index: 2.05, goodPasses: 80, goodPassPct: 44.4, errorAndOverpassPct: 15, jumpGoodPassPct: 36, jumpFloatGoodPassPct: 52, fbsoPct: 28 },
      defense: { blocks: 12, digs: 55 },
    },
    {
      id: 'p2',
      jersey: '1',
      name: 'Bravo',
      role: 'LIBEROS',
      points: 0,
      setsPlayed: 36,
      attack: { attempts: 0, kills: 0, killPct: null, eff: null, fbEff: null, transEff: null, errors: 0, errorPct: null, blocked: 0, blockedPct: null },
      serve: { attempts: 0, eff: null, aces: 0, errors: 0, errorPct: null, pointScoringPct: null, oppGoodPassPct: null },
      reception: { attempts: 240, index: 2.58, goodPasses: 155, goodPassPct: 64.6, errorAndOverpassPct: 5, jumpGoodPassPct: 60, jumpFloatGoodPassPct: 68, fbsoPct: 33 },
      defense: { blocks: 0, digs: 110 },
    },
    {
      id: 'p3',
      jersey: '4',
      name: 'Charlie',
      role: 'SETTERS',
      points: 45,
      setsPlayed: 36,
      attack: { attempts: 60, kills: 25, killPct: 41.7, eff: 0.35, fbEff: 0.35, transEff: 0.35, errors: 1, errorPct: 1.7, blocked: 3, blockedPct: 5 },
      serve: { attempts: 180, eff: -0.02, aces: 8, errors: 10, errorPct: 5.6, pointScoringPct: 46, oppGoodPassPct: 50 },
      reception: { attempts: 0, index: null, goodPasses: 0, goodPassPct: null, errorAndOverpassPct: null, jumpGoodPassPct: null, jumpFloatGoodPassPct: null, fbsoPct: null },
      defense: { blocks: 10, digs: 70 },
    },
  ],
  rotations: [
    { rotation: 1, fbsoPct: 44, soPct: 60, modSoPct: 56, earnedSoPct: 52, fbpsPct: 24, psPct: 38, pointDiff: 4, fbsoAttempts: 80, fbsoEff: 0.22, transAttempts: 60, transEff: 0.2, dumpPct: null, dumpEff: null },
    { rotation: 2, fbsoPct: 46, soPct: 62, modSoPct: 58, earnedSoPct: 54, fbpsPct: 25, psPct: 39, pointDiff: 10, fbsoAttempts: 80, fbsoEff: 0.25, transAttempts: 60, transEff: 0.21, dumpPct: null, dumpEff: null },
    { rotation: 3, fbsoPct: 45, soPct: 61, modSoPct: 57, earnedSoPct: 53, fbpsPct: 24, psPct: 37, pointDiff: 2, fbsoAttempts: 80, fbsoEff: 0.23, transAttempts: 60, transEff: 0.2, dumpPct: null, dumpEff: null },
    { rotation: 4, fbsoPct: 43, soPct: 59, modSoPct: 55, earnedSoPct: 51, fbpsPct: 23, psPct: 36, pointDiff: -2, fbsoAttempts: 80, fbsoEff: 0.21, transAttempts: 60, transEff: 0.18, dumpPct: 14, dumpEff: 0.35 },
    { rotation: 5, fbsoPct: 50, soPct: 66, modSoPct: 62, earnedSoPct: 58, fbpsPct: 26, psPct: 40, pointDiff: 14, fbsoAttempts: 80, fbsoEff: 0.31, transAttempts: 60, transEff: 0.24, dumpPct: 12, dumpEff: 0.4 },
    { rotation: 6, fbsoPct: 36, soPct: 50, modSoPct: 46, earnedSoPct: 42, fbpsPct: 20, psPct: 32, pointDiff: -28, fbsoAttempts: 80, fbsoEff: 0.04, transAttempts: 60, transEff: 0.12, dumpPct: 15, dumpEff: 0.2 },
  ],
  setTypes: [{ name: 'Go', attempts: 250, eff: 0.28 }, { name: 'Hut', attempts: 120, eff: 0.06 }],
  serveBreakdowns: [],
  conference: [],
  shots: [],
  notes: [],
})

describe('VolleyMetrics PDF parser helpers', () => {
  it('parses numbers with unicode minus and dashes', () => {
    expect(parseNum('−0.188')).toBe(-0.188)
    expect(parseNum('42.6%')).toBe(42.6)
    expect(parseNum('–')).toBeNull()
    expect(parseNum('')).toBeNull()
  })

  it('classifies VolleyMetrics vector shot colors', () => {
    expect(classifyColor('#007300')).toBe('kill')
    expect(classifyColor('#659b1e')).toBe('good')
    expect(classifyColor('#ffad3d')).toBe('inplay')
    expect(classifyColor('#ff0000')).toBe('error')
    expect(classifyColor('#000000')).toBeNull()
    // Red-orange is a blocked attack, but a serve the other team passed well.
    expect(classifyColor('#ff561e')).toBe('error')
    expect(classifyColor('#ff561e', 'serve')).toBe('inplay')
    expect(classifyColor('#cbc43d', 'serve')).toBe('inplay')
  })

  it('normalizes PDF vector lines to 0..100 court coordinates', () => {
    const box = { xMin: 20, yMin: 100, xMax: 120, yMax: 300 }
    const norm = normalizeShotToCourt({ x1: 110, y1: 210, x2: 40, y2: 120, color: '#007300' }, box)
    expect(norm).toEqual({ x1: 90, y1: 45, x2: 20, y2: 90 })
  })

  it('parses cover page and scoring by rotation tables', () => {
    const coverRows = groupRows([
      { str: 'Focus Team: Northside College', x: 170, y: 585 },
      { str: 'NSC', x: 280, y: 569 },
      { str: '(8 Matches)', x: 255, y: 550 },
      { str: 'Opponent', x: 100, y: 530 },
      { str: 'Portal ID', x: 230, y: 530 },
      { str: 'Set Results', x: 325, y: 530 },
      { str: 'West U', x: 100, y: 515 },
      { str: '02/10/2026', x: 170, y: 515 },
      { str: '123456', x: 230, y: 515 },
      { str: '3-1', x: 290, y: 515 },
      { str: '(25-18)', x: 325, y: 515 },
    ])
    const cover = parseCoverPage(coverRows)
    expect(cover.teamName).toBe('Northside College')
    expect(cover.teamCode).toBe('NSC')
    expect(cover.matchCount).toBe(8)
    expect(cover.matches).toHaveLength(1)

    const rotRows = groupRows([
      { str: 'SCORING BY ROTATION', x: 226, y: 309 },
      { str: 'NSC', x: 167, y: 295 },
      { str: 'R1', x: 219, y: 295 },
      { str: 'R2', x: 252, y: 295 },
      { str: 'R3', x: 285, y: 295 },
      { str: 'R4', x: 319, y: 295 },
      { str: 'R5', x: 352, y: 295 },
      { str: 'R6', x: 386, y: 295 },
      { str: 'TOT', x: 416, y: 295 },
      { str: 'SO', x: 171, y: 267 },
      { str: '60%', x: 215, y: 267 },
      { str: '62%', x: 249, y: 267 },
      { str: '58%', x: 282, y: 267 },
      { str: '57%', x: 315, y: 267 },
      { str: '68%', x: 349, y: 267 },
      { str: '51%', x: 382, y: 267 },
      { str: '59%', x: 418, y: 267 },
      { str: 'Pts DIFF', x: 154, y: 197 },
      { str: '4', x: 221, y: 197 },
      { str: '8', x: 251, y: 197 },
      { str: '-2', x: 285, y: 197 },
      { str: '-5', x: 318, y: 197 },
      { str: '12', x: 355, y: 197 },
      { str: '-25', x: 385, y: 197 },
      { str: '-8', x: 421, y: 197 },
    ])
    const parsedRot = parseScoringByRotation(rotRows, 'NSC')
    expect(parsedRot.soPct).toBe(59)
    expect(parsedRot.pointDiff).toBe(-8)
    expect(parsedRot.rotations[5]?.soPct).toBe(51)
    expect(parsedRot.rotations[5]?.pointDiff).toBe(-25)
  })
})

describe('Scouting insights and zones', () => {
  it('computes 6-zone percentages and out-of-bounds counts', () => {
    const shots: CourtShot[] = [
      { skill: 'attack', player: 'Team', category: 'Go', phase: 'all', rotation: null, x1: 90, y1: 45, x2: 15, y2: 85, outcome: 'kill' },
      { skill: 'attack', player: 'Team', category: 'Go', phase: 'all', rotation: null, x1: 90, y1: 45, x2: 20, y2: 90, outcome: 'inplay' },
      { skill: 'attack', player: 'Team', category: 'Go', phase: 'all', rotation: null, x1: 90, y1: 45, x2: 50, y2: 58, outcome: 'kill' },
      { skill: 'attack', player: 'Team', category: 'Go', phase: 'all', rotation: null, x1: 90, y1: 45, x2: 108, y2: 80, outcome: 'error' },
    ]
    // A block touch only has a guessed landing, so no zone counts it.
    shots.push({ skill: 'attack', player: 'Team', category: 'Go', phase: 'all', rotation: null, x1: 90, y1: 45, x2: 50, y2: 94.4, outcome: 'kill', guess: true })
    const summary = computeZoneSummary(shots)
    expect(summary.guesses).toBe(1)
    // Numbered as our own players stand, facing the net.
    expect(summary.zones.map((z) => [z.label, z.zone])).toEqual([['Front Left', 4], ['Front Mid', 3], ['Front Right', 2], ['Back Left', 5], ['Back Mid', 6], ['Back Right', 1]])
    expect(summary.inCourt).toBe(3)
    expect(summary.outOfBounds).toBe(1)
    expect(summary.zones.find((z) => z.label === 'Back Left')?.count).toBe(2)
    expect(summary.zones.find((z) => z.label === 'Front Mid')?.count).toBe(1)
  })

  it('builds coach highlights for weak rotation, serve targets, dumps, and servers', () => {
    const highlights = buildHighlights(syntheticReport())
    expect(highlights.some((h) => h.title.includes('Rotation 6'))).toBe(true)
    expect(highlights.some((h) => h.tag === 'Serve Plan' && h.detail.includes('Alpha') && h.detail.includes('jump spin'))).toBe(true)
    expect(highlights.some((h) => h.tag === 'Setter Alert' && h.detail.includes('14% in R4'))).toBe(true)
    expect(highlights.some((h) => h.tag === 'Danger Server' && h.detail.includes('Top ace threat'))).toBe(true)
    expect(fmtEff(0.277)).toBe('.277')
    expect(fmtEff(-0.105)).toBe('-.105')
  })

  it('saves, updates notes, and deletes scouting reports in Dexie', async () => {
    const repo = new DexiePracticeRepository(`scouting-test-${crypto.randomUUID()}`)
    const saved = await repo.saveScoutingReport(syntheticReport())
    expect((await repo.listScoutingReports())).toHaveLength(1)
    await repo.updateScoutingNotes(saved.id, ['Serve #10 early', 'Watch #4 dump'])
    const after = await repo.listScoutingReports()
    expect(after[0]?.notes).toEqual(['Serve #10 early', 'Watch #4 dump'])
    await repo.deleteScoutingReport(saved.id)
    expect((await repo.listScoutingReports())).toHaveLength(0)
    await repo.db.delete()
  })
})
