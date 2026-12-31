import 'fake-indexeddb/auto'
import { describe, expect, it } from 'vitest'
import { buildHighlights, defaultCoachNotes } from '../../src/scouting/insights'
import { compareRoster, parseOpponentRoster, sameName } from '../../src/scouting/opponentRoster'
import { DexiePracticeRepository } from '../../src/storage/dexieRepository'
import { syntheticReport } from '../fixtures/scoutingReport'

const ONE = { jersey: '4', name: 'Test Bravo', position: 'OH', height: `6'2"`, year: 'So.' }
const TWO = { jersey: '12', name: 'Demo O’Delta-Echo', position: 'L/DS', height: `5'10"`, year: 'Fr.' }

describe('reading a roster page', () => {
  const read = (text: string) => parseOpponentRoster(text)
  it('reads cards, with the position and height above the number', () => {
    expect(read(`2027 Men's Volleyball Roster\nPlayers\n\nOutside Hitter 6'2" 630 Volleyball\n4\n Test Bravo\nSophomore Elgin, Ill. Elgin\nFull Bio\nHide/Show Additional Information For Test Bravo\nL/DS 5'10"\n12\n Demo O’Delta-Echo\nR-Freshman Lodi, Wis. Lodi\nFull Bio\nCoaching Staff`))
      .toEqual({ season: '2027', players: [ONE, TWO] })
  })
  it('reads the last card even if the copy stops there', () => {
    expect(read(`OH 6'2"\n4\nTest Bravo\nSophomore`).players).toEqual([ONE])
  })
  it('reads tables, whatever the column order', () => {
    expect(read('2026-27 Roster\nNO.\tFULL NAME\tPOS.\tHT.\tYEAR\tHOMETOWN\n4\tTest Bravo\tOH\t6-2\tSo.\tElgin, Ill.\n12\tDemo O’Delta-Echo\tL/DS\t5-10\tFr.\tLodi, Wis.').players).toEqual([ONE, TWO])
    expect(read('4\t\nTest Bravo\nOH\tSo\t6-2\tElgin, Ill. / Elgin HS /\n12\t\nDemo O’Delta-Echo\n\u00a0\t\u00a0\t\u00a0\t/ /').players)
      .toEqual([ONE, { ...TWO, position: '', height: '', year: '' }])
  })
  it('reads pages that label every detail', () => {
    expect(read(`Jersey Number4\nTest Bravo\nPositionOH Academic Year So.Height 6' 2''\nHometownElgin, Ill.\nExpand for more info about Test Bravo\n\nJersey Number12\nDemo O’Delta-Echo\nPositionL/DS Academic Year Fr.Height 5' 10''`).players).toEqual([ONE, TWO])
  })
  it('finds nobody in other text', () => {
    expect(read('Call 800-333-2275\n60045\nLake Forest, Ill.\n3\nwins').players).toEqual([])
  })
})

describe('comparing it with the report', () => {
  const now = (jersey: string, name: string) => ({ ...ONE, jersey, name })
  it('matches last names, swapped names and new numbers', () => {
    expect(sameName('Bravo', 'Test Bravo')).toBe(true)
    expect(sameName('Bravo Test', 'Test Bravo')).toBe(true)
    expect(sameName('Delta-Echo', 'Demo Délta-Echo')).toBe(true)
    expect(sameName('Brav', 'Test Bravo')).toBe(false)
    const c = compareRoster(syntheticReport().players, { players: [now('99', 'Test Bravo'), now('10', 'Kim Alpha'), now('7', 'Lee Foxtrot')] })
    expect(c.gone.map((p) => p.name)).toEqual(['Charlie'])
    expect(c.fresh.map((p) => p.name)).toEqual(['Lee Foxtrot'])
    expect(c.back.map((b) => [b.player.name, b.now.jersey])).toEqual([['Alpha', '10'], ['Bravo', '99']])
  })
  it('keeps two players with one last name apart by number', () => {
    const [a] = syntheticReport().players
    const twins = [{ ...a!, id: 'x', jersey: '8' }, { ...a!, id: 'y', jersey: '10' }]
    const c = compareRoster(twins, { players: [now('10', 'Kim Alpha')] })
    expect([c.back[0]!.player.id, c.gone[0]!.id]).toEqual(['y', 'x'])
  })
  it('drops players who left from the game plan, but keeps what coaches wrote', async () => {
    const repo = new DexiePracticeRepository(`roster-${crypto.randomUUID()}`)
    const report = syntheticReport()
    const automatic = defaultCoachNotes(report)
    expect(automatic.join()).toContain('Alpha')
    // One automatic note was removed by a coach, and must not come back.
    await repo.saveScoutingReport({ ...report, notes: [...automatic.slice(1), 'Alpha was tough last year'] })
    await repo.saveOpponentRoster(report.id, { season: '2027', players: [now('1', 'Test Bravo'), now('4', 'Sam Charlie')] })
    const [saved] = await repo.listScoutingReports()
    expect(buildHighlights(saved!).map((h) => h.title + h.detail).join()).not.toContain('Alpha')
    expect(saved!.notes.filter((n) => n.includes('Alpha'))).toEqual(['Alpha was tough last year'])
    expect(saved!.notes).not.toContain(automatic[0])
    // Importing the report again keeps the roster.
    await repo.saveScoutingReport(report)
    expect((await repo.listScoutingReports())[0]!.roster?.season).toBe('2027')
  })
})
