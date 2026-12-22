import { SERVE_LABEL, SERVE_TYPES } from '../scoring/scoring'

const isRow = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v)
const inRange = (v: unknown): v is number => typeof v === 'number' && v >= 0 && v <= 3

/** Explains what is wrong with report settings, or returns null when they are usable. */
export function settingsProblem(value: unknown): string | null {
  if (!isRow(value) || !isRow(value.targets)) return 'The report settings are incomplete.'
  if (!Number.isInteger(value.minReps) || (value.minReps as number) < 1) {
    return 'The minimum number of reps must be a whole number of 1 or more.'
  }
  for (const serve of SERVE_TYPES) {
    const target = value.targets[serve]
    if (target === undefined) continue
    if (!isRow(target) || !inRange(target.low) || !inRange(target.strong)) {
      return `Enter both ${SERVE_LABEL[serve]} targets as averages from 0 to 3, or leave both empty.`
    }
    if (target.low > target.strong) {
      return `The ${SERVE_LABEL[serve]} “needs work” number must not be higher than the “strong” number.`
    }
  }
  return null
}
