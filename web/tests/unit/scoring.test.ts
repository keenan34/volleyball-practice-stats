import { describe, expect, it } from 'vitest'
import {
  countGrades, floatTopspinDifference, formatGrade, formatRate, metrics, scoreReps,
  type Grade, type ScorableRep, type ServeType,
} from '../../src/scoring/scoring'

const rep = (playerId: string, serveType: ServeType, grade: Grade, voided = false): ScorableRep => ({
  playerId, serveType, grade, voidedAt: voided ? '2026-12-15T22:32:16.450Z' : null,
})

describe('PLAN.md section 6 example', () => {
  const step1 = [rep('A', 'float', 3), rep('A', 'float', 3), rep('B', 'float', 0)]
  const step2 = [...step1, rep('A', 'topspin', 2), rep('B', 'topspin', 1)]

  it('step 1: three float reps', () => {
    const m = scoreReps(step1)
    expect(m.reps).toBe(3)
    expect(formatGrade(m.meanGrade)).toBe('2.00')
    expect(formatRate(m.zeroRate)).toBe('33.3%')
  })
  it('step 2: topspin mean and difference', () => {
    const float = scoreReps(step2, { serveType: 'float' })
    const topspin = scoreReps(step2, { serveType: 'topspin' })
    expect(scoreReps(step2).reps).toBe(5)
    expect(topspin.meanGrade).toBe(1.5)
    expect(floatTopspinDifference(float, topspin)).toBe(0.5)
  })
  it('step 3: a void leaves B with no topspin average', () => {
    const reps = [...step2.slice(0, 4), rep('B', 'topspin', 1, true)]
    expect(scoreReps(reps).reps).toBe(4)
    expect(scoreReps(reps, { serveType: 'topspin' }).meanGrade).toBe(2)
    expect(formatGrade(scoreReps(reps, { playerId: 'B', serveType: 'topspin' }).meanGrade)).toBe('No reps')
  })
  it('step 4: corrected float values', () => {
    const m = scoreReps([rep('A', 'float', 3), rep('A', 'float', 3), rep('B', 'float', 1)])
    expect(formatGrade(m.meanGrade)).toBe('2.33')
    expect(formatRate(m.zeroRate)).toBe('0.0%')
  })
})

describe('edge cases', () => {
  it('separates no reps from all zeros', () => {
    expect(metrics({ n0: 0, n1: 0, n2: 0, n3: 0 }).meanGrade).toBeNull()
    expect(metrics({ n0: 4, n1: 0, n2: 0, n3: 0 })).toMatchObject({ meanGrade: 0, zeroRate: 1, grade2PlusRate: 0 })
  })
  it('has no difference when a serve type is missing', () => {
    expect(floatTopspinDifference(scoreReps([rep('A', 'float', 3)]), scoreReps([]))).toBeNull()
  })
  it('gives a negative difference when topspin is higher', () => {
    expect(floatTopspinDifference(scoreReps([rep('A', 'float', 1)]), scoreReps([rep('A', 'topspin', 3)]))).toBe(-2)
  })
  it('weights the team by reps, not by player averages', () => {
    const reps = [rep('A', 'float', 3), rep('A', 'float', 3), rep('A', 'float', 3), rep('B', 'float', 0)]
    expect(scoreReps(reps).meanGrade).toBe(2.25)
  })
  it.each([4, -1, 1.5, NaN, null])('rejects grade %s', (grade) => {
    expect(() => countGrades([{ ...rep('A', 'float', 0), grade: grade as Grade }])).toThrow(/Invalid grade/)
  })
})
