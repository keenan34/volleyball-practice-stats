import { expect, it } from 'vitest'
import { localDate } from '../../src/practice/localDate'

it('uses the team date on each side of local midnight', () => {
  expect(localDate(new Date('2026-12-16T05:59:59Z'), 'America/Chicago')).toBe('2026-12-15')
  expect(localDate(new Date('2026-12-16T06:00:00Z'), 'America/Chicago')).toBe('2026-12-16')
})
