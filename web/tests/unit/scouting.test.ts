import 'fake-indexeddb/auto'
import Dexie from 'dexie'
import { describe, expect, it } from 'vitest'
import { buildHighlights, buildServerRows, computeZoneSummary, fmtEff, zoneCallout } from '../../src/scouting/insights'
import {
  classifyColor,
  groupRows,
  normalizeShotToCourt,
  parseCoverPage,
  parseNum,
  parseScoringByRotation,
} from '../../src/scouting/pdfParser'
import { mergeScouting, packReport, scoutingId, unpackReport } from '../../src/scouting/sharing'
import { mergeStaffReceive, summarizeStaffReceive } from '../../src/scouting/staffReceive'
import type { CourtShot, StaffReceiveEntry } from '../../src/scouting/types'
import { DexiePracticeRepository } from '../../src/storage/dexieRepository'
import { syntheticReport } from '../fixtures/scoutingReport'
import { noteWithOurName, setCalls, sharedName } from '../../src/scouting/setNames'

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
    await repo.changeScoutingNotes(saved.id, () => ['Serve #10 early', 'Watch #4 dump'])
    const after = await repo.listScoutingReports()
    expect(after[0]?.notes).toEqual(['Serve #10 early', 'Watch #4 dump'])
    await repo.deleteScoutingReport(saved.id)
    expect((await repo.listScoutingReports())).toHaveLength(0)
    await repo.db.delete()
  })

  it('names a report after the college, not its initials', () => {
    expect(scoutingId('Northside College')).toBe('scout-northside-college')
    expect(scoutingId('Northside College Men’s')).toBe('scout-northside-college')
    expect(scoutingId('Northern State College')).not.toBe(scoutingId('Northside College'))
  })

  it('packs a full season small enough for one document, and refuses a damaged one', () => {
    const shots: CourtShot[] = Array.from({ length: 11_000 }, (_, i) => ({
      skill: i % 5 ? 'attack' : 'serve', player: `Player ${i % 12}`, category: ['Go', 'Hut', 'X'][i % 3]!, phase: 'all', rotation: null,
      x1: (i * 37 % 1000) / 10, y1: (i * 53 % 450) / 10, x2: (i * 7919 % 1000) / 10, y2: 50 + (i * 104729 % 500) / 10, outcome: i % 2 ? 'kill' : 'inplay',
    }))
    const packed = packReport({ ...syntheticReport(), shots })
    expect(JSON.stringify(packed).length).toBeLessThan(600_000)
    expect(unpackReport(packed)).toEqual({ ...syntheticReport(), shots })
    expect(() => unpackReport({ ...packed, shots: 'nonsense' })).toThrow('damaged')
    expect(() => unpackReport({ ...packed, report: { ...packed.report, notes: [5 as never] } })).toThrow('damaged')
  })

  it('renames reports saved before sharing, and queues them for the team', async () => {
    const name = `old-${crypto.randomUUID()}`
    const old = new Dexie(name)
    old.version(6).stores({ scoutingReports: 'id, updatedAt', outbox: 'key', bases: 'key', teams: 'id', players: 'id, teamId' })
    await old.table('scoutingReports').add({ ...syntheticReport(), id: 'scout-nsc', notes: ['Keep me'] })
    old.close()
    const repo = new DexiePracticeRepository(name, true)
    expect(await repo.listScoutingReports()).toMatchObject([{ id: 'scout-northside-college', notes: ['Keep me'] }])
    expect((await repo.db.outbox.toArray()).map((o) => o.key)).toEqual(['scout-northside-college'])
    await repo.db.delete()
  })
})

describe('our names for set calls', () => {
  it('lists every attack call once, most used first, without rotations or serves', () => {
    const shot = { skill: 'attack' as const, player: 'Team', category: 'Bic', phase: 'all' as const, rotation: null, x1: 1, y1: 1, x2: 1, y2: 1, outcome: 'kill' as const }
    const report = { ...syntheticReport(), shots: [shot, { ...shot, category: 'Rotation 1', rotation: 1 as const }, { ...shot, skill: 'serve' as const, category: 'Jump Float' }] }
    expect(setCalls([report, report])).toEqual(['Go', 'Hut', 'Bic'])
  })
  it('spots a name used twice, and renames only automatic notes', () => {
    expect(sharedName(['Go', 'Hut', ' go '])).toBe('go')
    expect(sharedName(['Go', 'Hut'])).toBeNull()
    const nameOf = (c: string) => (c === 'Hut' ? 'High' : c)
    expect(noteWithOurName('Out-of-system Hut sets drop to .100', nameOf)).toBe('Out-of-system High sets drop to .100')
    expect(noteWithOurName('Hut is slow', nameOf)).toBe('Hut is slow')
  })
})

describe('servers, defensive callout, and staff 0-3 receive stats', () => {
  it('combines serve breakdowns with player Opp GP%, and falls back when breakdowns are absent', () => {
    const base = syntheticReport()
    const fallback = buildServerRows(base)
    expect(fallback.map((r) => [r.player, r.attempts, r.oppGoodPassPct])).toEqual([
      ['Charlie', 180, 50],
      ['Alpha', 150, 40],
    ])
    const withBreakdowns = buildServerRows({
      ...base,
      serveBreakdowns: [
        { player: 'Test Alpha', serveType: 'Jump Spin', speed: 'Fast', attempts: 140, acePct: 12, errorPct: 14, overpassPct: 6, psPct: 44 },
      ],
    })
    expect(withBreakdowns[0]).toMatchObject({ player: 'Test Alpha', jersey: '10', serveType: 'Jump Spin', oppGoodPassPct: 40 })
  })

  it('summarizes top landing zones for attacks and serves', () => {
    const atkShots: CourtShot[] = [
      { skill: 'attack', player: 'Team', category: 'Go', phase: 'all', rotation: null, x1: 90, y1: 45, x2: 15, y2: 85, outcome: 'kill' },
      { skill: 'attack', player: 'Team', category: 'Go', phase: 'all', rotation: null, x1: 90, y1: 45, x2: 20, y2: 90, outcome: 'inplay' },
      { skill: 'attack', player: 'Team', category: 'Go', phase: 'all', rotation: null, x1: 90, y1: 45, x2: 50, y2: 85, outcome: 'kill' },
    ]
    const callout = zoneCallout(computeZoneSummary(atkShots), 'attack')
    expect(callout).toContain('Zone 5')
    expect(callout).toContain('Zone 6')
  })

  it('calculates, saves, sync-merges, and preserves staff 0-3 receive grades across PDF re-imports', async () => {
    const entry: StaffReceiveEntry = {
      id: 'p1',
      jersey: '10',
      name: 'Alpha',
      float: { n0: 1, n1: 2, n2: 3, n3: 4 },
      topspin: { n0: 2, n1: 2, n2: 1, n3: 0 },
      updatedAt: '2026-01-12T10:00:00.000Z',
    }
    const summary = summarizeStaffReceive(entry)
    expect(summary.split).toBe(true)
    expect(summary.total.reps).toBe(15)
    expect(summary.float?.meanGrade).toBeCloseTo(2.0, 2)
    expect(summary.topspin?.meanGrade).toBeCloseTo(0.8, 2)

    const repo = new DexiePracticeRepository(`staff-receive-${crypto.randomUUID()}`)
    const saved = await repo.saveScoutingReport(syntheticReport())
    await repo.saveStaffReceive(saved.id, [entry])
    // Re-importing the VolleyMetrics PDF keeps the staff 0-3 stats intact.
    await repo.saveScoutingReport(syntheticReport())
    const after = (await repo.listScoutingReports())[0]!
    expect(after.staffReceive).toEqual([entry])

    // Packing and merging across two devices keeps edits from both.
    const packed = packReport(after)
    expect(unpackReport(packed).staffReceive).toEqual([entry])
    const otherEntry: StaffReceiveEntry = {
      id: 'p2',
      jersey: '1',
      name: 'Bravo',
      all: { n0: 0, n1: 1, n2: 4, n3: 5 },
      updatedAt: '2026-01-12T11:00:00.000Z',
    }
    const merged = mergeScouting(
      packReport(syntheticReport()),
      packed,
      packReport({ ...syntheticReport(), staffReceive: [otherEntry] }),
    )
    expect(merged.report.staffReceive?.map((e) => e.id).sort()).toEqual(['p1', 'p2'])
    expect(mergeStaffReceive([entry], [], [entry])).toBeUndefined()
    await repo.db.delete()
  })
})
