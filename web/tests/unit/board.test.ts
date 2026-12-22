import { describe, expect, it } from 'vitest'
import { buildBoard, compareTwo, ordinal, placeOnCourt, type BoardData } from '../../src/reports/board'
import type { HistoricalStat, Player } from '../../src/storage/types'

const names = ['Ann', 'Bo', 'Cy', 'Di']
const players = names.map((displayName, i) => ({ id: `p${i}`, displayName, jersey: String(i + 1), active: true }) as Player)
const serve = (i: number, good: number, bad: number, total: number) =>
  ({ playerId: `p${i}`, kind: 'serve', context: null, good, bad, total }) as unknown as HistoricalStat
const data = (stats: HistoricalStat[]): BoardData => ({
  chosen: [], players, settings: { targets: {}, minReps: 20 },
  history: { reps: [], counts: [], stats } as unknown as BoardData['history'],
})

describe('board', () => {
  const board = buildBoard('serving', data([serve(0, 5, 10, 50), serve(1, 10, 5, 50), serve(2, 5, 10, 50), serve(3, 3, 0, 3)]))

  it('ranks best first, shares a rank on a tie, and benches small samples', () => {
    expect(board.entries.map((e) => [e.label, e.rank])).toEqual([['Bo', 1], ['Ann', 2], ['Cy', 2], ['Di', null]])
    expect(board.bench.map((e) => e.label)).toEqual(['Di'])
  })
  it('puts better players right of the average and worse ones left', () => {
    expect(board.average).toBeCloseTo(-2 / 153)
    expect(board.ranked[0]).toMatchObject({ tone: 'strong', offset: 1 })
    expect(board.ranked[1]!.offset).toBeLessThan(0)
    expect(board.ranked[1]!.tone).toBe('low')
  })
  it('never overlaps players or puts them outside the court', () => {
    const placed = placeOnCourt(board.ranked, 18)
    for (const a of placed) {
      expect(a.x).toBeGreaterThanOrEqual(9)
      expect(a.x).toBeLessThanOrEqual(91)
      for (const b of placed) if (a !== b && a.lane === b.lane) expect(Math.abs(a.x - b.x)).toBeGreaterThanOrEqual(18)
    }
  })
  it('names a winner only when both players have enough reps', () => {
    expect(compareTwo([board], 'p0', 'p1')[0]!.winner).toBe('b')
    expect(compareTwo([board], 'p1', 'p3')[0]!.winner).toBeNull()
    expect(compareTwo([board], 'p0', 'p2')[0]!.winner).toBeNull()
  })
  it('handles an empty team', () => {
    expect(buildBoard('topspin', data([]))).toMatchObject({ entries: [], average: null })
  })
  it('writes ranks', () => {
    expect([1, 2, 3, 4, 11, 12, 13, 21, 22, 101].map(ordinal)).toEqual(['1st', '2nd', '3rd', '4th', '11th', '12th', '13th', '21st', '22nd', '101st'])
  })
})
