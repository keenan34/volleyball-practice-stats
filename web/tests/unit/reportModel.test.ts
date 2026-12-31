import { describe, expect, it } from 'vitest'
import { overviewCsv } from '../../src/exports/overviewCsv'
import { buildBoard } from '../../src/reports/board'
import { columnsFor, NEEDS, needsWork, sortPlayers } from '../../src/reports/columns'
import { buildSessions, filterSessions, readFilter, standing, writeFilter } from '../../src/reports/passing'
import { buildReport, filterByPosition, filterHistoryStats, midrank, MIN_POOL, positionsIn, searchPlayers, trend } from '../../src/reports/reportModel'
import { countGrades, metrics, type Grade } from '../../src/scoring/scoring'
import { season } from '../fixtures/season'

const saved = season()
const bundles = saved.practices.map((practice) => {
  const drills = saved.drills.filter((d) => d.practiceId === practice.id)
  return { practice, drills, receptions: saved.receptions.filter((r) => drills.some((d) => d.id === r.drillId)) }
})
const history = { reps: [], counts: [], stats: saved.historicalStats } as never
const sessions = buildSessions(bundles as never, history, saved.players)
const report = (query: string) => {
  const filter = readFilter(query)
  return buildReport({ chosen: filterSessions(sessions, filter), history, players: saved.players, settings: saved.teams[0]!.settings! }, filter)
}
const all = report('')
const player = (n: number) => all.roster.find((p) => p.id === `season-player-${n}`)!

describe('what the numbers mean', () => {
  it('averages every rep, not every player', () => {
    const grades = (...list: Grade[]) => metrics(countGrades(list.map((grade) => ({ grade, voidedAt: null }) as never)))
    expect(grades(0, 1, 1, 2, 2, 2, 3, 3, 3, 3).meanGrade).toBe(2)
    expect(grades(3, 1, 1, 1, 1, 1, 1, 1, 1, 1).meanGrade).toBeCloseTo(1.2)
  })
  it('treats exactly on a target as in between', () => {
    const at = (mean: number) => standing({ reps: 100, meanGrade: mean } as never, { low: 1.67, strong: 2 }, 20)
    expect([1.6699, 1.67, 2, 2.0001].map(at)).toEqual(['low', 'middle', 'middle', 'strong'])
  })
})

describe('report model', () => {
  it('gives every surface the numbers the rankings use', () => {
    for (const skill of ['topspin', 'float', 'attacking', 'serving', 'short-court'] as const) {
      const board = buildBoard(skill, { chosen: sessions, history, players: saved.players, settings: saved.teams[0]!.settings! })
      for (const e of board.entries) expect(all.roster.find((p) => p.id === e.playerId)!.metrics[skill].entry).toEqual(e)
    }
    expect(player(0).metrics['short-court'].text).toBe('101–100')
    expect(player(6).metrics.serving.text).toBe('−1.000')
  })
  it('tells missing from too few', () => {
    expect(player(5).metrics.topspin).toMatchObject({ evidence: 'missing', text: '–', percentile: null })
    expect(player(11).metrics.topspin).toMatchObject({ evidence: 'limited', percentile: null })
    expect(player(1).metrics.topspin.evidence).toBe('qualified')
  })
  it('places ties together in the middle of their share', () => {
    expect(midrank([1, 2, 2, 3], 2)).toBe(50)
    expect(midrank([1, 2, 2, 3], 3)).toBe(87.5)
    expect(MIN_POOL).toBe(3)
  })
  it('never shows season totals as part of a shorter range', () => {
    const one = report('last=1')
    expect(one.hasTotals).toBe(false)
    expect(one.sessions).toHaveLength(1)
    for (const p of one.roster) for (const s of ['attacking', 'serving', 'short-court'] as const) expect(p.metrics[s].evidence).toBe('missing')
  })
  it('shows dated Excel stats only when the date filter includes their date', () => {
    const dated = { batch: saved.importBatches[0]!, reps: [], counts: [], stats: saved.historicalStats.map((s) => ({ ...s, localDate: '2026-10-20' })) }
    expect(filterHistoryStats(dated, sessions, readFilter('from=2026-10-01&to=2026-10-31'))?.stats).toHaveLength(saved.historicalStats.length)
    expect(filterHistoryStats(dated, sessions, readFilter('from=2026-09-01&to=2026-09-30'))).toBeNull()
    expect(filterHistoryStats(dated, sessions, readFilter('practice=excel-2026-10-20'))?.stats).toHaveLength(saved.historicalStats.length)
  })
  it('takes the newest dated practices and keeps the range in the address', () => {
    expect(filterSessions(sessions, readFilter('last=5')).map((s) => s.id)).toEqual(sessions.filter((s) => s.localDate).slice(-5).map((s) => s.id))
    expect(readFilter(writeFilter(readFilter('last=5'))).last).toBe(5)
    expect(readFilter('last=-2').last).toBeNull()
    expect(trend(sessions, 'float')).toHaveLength(12)
  })
})

describe('finding and ordering players', () => {
  const found = (q: string) => searchPlayers(all.roster, q).map((p) => p.name)
  it('finds names without accents and exact numbers', () => {
    expect(found('ibanez')).toEqual(['José Ibáñez'])
    expect(found('0')).toEqual(['Tobias Vandersteenhoven-Okonkwo'])
    expect(found('#1')).toEqual(['Milo Hart'])
    expect(found('nobody')).toEqual([])
    expect(found(' ')).toHaveLength(17)
  })
  it('filters by position including multi-position players', () => {
    expect(positionsIn(all.roster).map((p) => p.value)).toEqual(['OH', 'OPP', 'MB', 'S', 'L'])
    const opp = filterByPosition(all.roster, 'OPP')
    expect(opp.length).toBeGreaterThan(0)
    expect(opp.every((p) => p.position?.includes('OPP'))).toBe(true)
    expect(filterByPosition(all.roster, 'OH').some((p) => p.position === 'OH/OPP')).toBe(true)
    expect(filterByPosition(all.roster, '')).toHaveLength(17)
  })
  it('keeps small samples and blanks last in both directions', () => {
    const columns = columnsFor('players', all, null)
    for (const first of [true, false]) {
      const order = sortPlayers(all.roster, columns, { id: 'topspin', first }, all).map((p) => p.metrics.topspin.evidence)
      expect(order).toEqual([...order].sort((a, b) => ['qualified', 'limited', 'missing'].indexOf(a) - ['qualified', 'limited', 'missing'].indexOf(b)))
    }
    const best = sortPlayers(all.roster, columns, { id: 'topspin', first: true }, all)
    expect(best[0]!.metrics.topspin.entry!.rank).toBe(1)
  })
  it('puts the most red results first, and never someone with nothing ranked', () => {
    const active = sortPlayers(all.roster, columnsFor('players', all, null), { id: NEEDS, first: true }, all).filter((p) => p.active)
    const reds = active.map((p) => needsWork(p).length)
    expect(reds).toEqual([...reds].sort((a, b) => b - a))
    expect(needsWork(active[0]!)).toEqual(['topspin', 'float', 'attacking'])
    const blank = { ...active[0]!, id: 'blank', metrics: Object.fromEntries(Object.entries(active[0]!.metrics).map(([k, m]) => [k, { ...m, entry: null, percentile: null }])) as typeof active[0]['metrics'] }
    expect(sortPlayers([blank, ...active], [], { id: NEEDS, first: true }, all).at(-1)!.id).toBe('blank')
  })
  it('exports the same values and leaves unranked players without a rank', () => {
    const lines = overviewCsv(all.roster).trim().split('\r\n').map((l) => l.split(','))
    const col = (name: string) => lines[0]!.findIndex((h) => h.replace('\uFEFF', '') === name)
    const row = (id: string) => lines.find((l) => l[0] === id)!
    expect(lines).toHaveLength(18)
    expect(Number(row('season-player-1')[col('topspin_value')])).toBeCloseTo(player(1).metrics.topspin.entry!.value)
    expect(row('season-player-11')[col('topspin_rank')]).toBe('')
    expect(row('season-player-5')[col('float_value')]).toBe('')
  })
})
