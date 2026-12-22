import 'fake-indexeddb/auto'
import { beforeEach, describe, expect, it } from 'vitest'
import { repCsv } from '../../src/exports/repCsv'
import { reportCsv, SUMMARY_COLUMNS, summaryCsv } from '../../src/exports/summaryCsv'
import { DrillRecorder } from '../../src/practice/recorder'
import {
  buildSessions, filterSessions, lowestFirst, lowestWithEvidence, passerRows, readFilter, scoreSessions, standing, writeFilter,
} from '../../src/reports/passing'
import { metrics, type Grade, type ServeType } from '../../src/scoring/scoring'
import { parseBackup, serializeBackup } from '../../src/storage/backup'
import { DexiePracticeRepository } from '../../src/storage/dexieRepository'
import { DEFAULT_SETTINGS, ValidationError } from '../../src/storage/types'

let repo: DexiePracticeRepository
let ids: string[]
const ALL = readFilter('')
const sessions = async () => buildSessions(await repo.listBundles(), await repo.getHistory(), await repo.listPlayers())

async function practice(localDate: string, reps: [number, ServeType, Grade][], finish = true) {
  const made = await repo.createPractice({ localDate, drillName: 'Drill, "A"', playerIds: ids, serveType: 'float' })
  const r = new DrillRecorder(repo, made.drills[0]!, [])
  for (const [player, serve, grade] of reps) {
    await r.setServeType(serve)
    await r.record(ids[player]!, grade)
  }
  if (finish) await repo.finishPractice(made.practice.id)
  return { id: made.practice.id, r }
}
beforeEach(async () => {
  repo = new DexiePracticeRepository(`report-${crypto.randomUUID()}`)
  await repo.initialize()
  ids = (await repo.listPlayers()).map((p) => p.id)
})

describe('report filters', () => {
  it('uses finished practices only, with inclusive dates', async () => {
    const a = await practice('2026-10-01', [[0, 'float', 3]])
    const b = await practice('2026-10-08', [[0, 'float', 1]])
    await practice('2026-10-05', [[0, 'float', 0]], false)
    const all = await sessions()
    const pick = (query: string) => filterSessions(all, readFilter(query)).map((x) => x.id)
    expect(pick('')).toEqual([a.id, b.id])
    expect(pick('from=2026-10-08')).toEqual([b.id])
    expect(pick('to=2026-10-01')).toEqual([a.id])
    expect(pick('from=2026-10-02&to=2026-10-07')).toEqual([])
    expect(pick(`practice=${b.id}`)).toEqual([b.id])
  })
  it('round-trips through the address and ignores nonsense', () => {
    const f = readFilter('practice=p1&from=2026-10-01&to=2026-10-31&serve=topspin')
    expect(readFilter(writeFilter(f).slice(1))).toEqual(f)
    expect(readFilter('from=yesterday&serve=jump')).toEqual(ALL)
    expect(writeFilter(ALL)).toBe('')
  })
})

describe('passer rows', () => {
  it('pools reps across practices, skips voided ones, and uses the current name', async () => {
    await practice('2026-10-01', [[0, 'topspin', 3], [0, 'topspin', 3], [0, 'topspin', 3]])
    const { r } = await practice('2026-10-02', [[0, 'topspin', 0], [1, 'float', 2], [1, 'float', 0]], false)
    await r.undo()
    await repo.finishPractice((await repo.listBundles())[1]!.practice.id)
    await repo.updatePlayer(ids[0]!, { displayName: 'New name' })
    const rows = passerRows(await sessions())
    expect(rows[0]).toMatchObject({ label: 'New name', topspin: { reps: 4, meanGrade: 2.25 }, difference: null })
    expect(rows[1]).toMatchObject({ float: { reps: 1, meanGrade: 2 } })
    expect(rows[2]!.float.meanGrade).toBeNull()
  })
  it('puts the lowest average first, players without reps last, and needs evidence for a headline', async () => {
    await practice('2026-10-01', [[0, 'topspin', 2], [0, 'topspin', 2], [1, 'topspin', 1]])
    const rows = passerRows(await sessions())
    expect(lowestFirst(rows, 'topspin').map((r) => r.playerId)).toEqual([ids[1], ids[0], ids[2]])
    expect(lowestWithEvidence(rows, 'topspin', { targets: {}, minReps: 2 })!.playerId).toBe(ids[0])
    expect(lowestWithEvidence(rows, 'topspin', DEFAULT_SETTINGS)).toBeNull()
  })
  it('matches the team total to the sum of its players', async () => {
    await practice('2026-10-01', [[0, 'topspin', 2], [1, 'topspin', 0], [2, 'float', 3]])
    const all = await sessions()
    const team = scoreSessions(all, { serveType: 'float' }).reps + scoreSessions(all, { serveType: 'topspin' }).reps
    expect(team).toBe(3)
    expect(passerRows(all).reduce((n, r) => n + r.topspin.reps + r.float.reps, 0)).toBe(team)
  })
})

describe('targets', () => {
  const of = (n0: number, n1: number, n2: number, n3: number) => metrics({ n0, n1, n2, n3 })
  const target = { low: 1, strong: 2 }
  it('treats a score exactly on a line as in between', () => {
    expect(standing(of(0, 5, 0, 0), target, 5)).toBe('middle')
    expect(standing(of(0, 0, 5, 0), target, 5)).toBe('middle')
    expect(standing(of(1, 4, 0, 0), target, 5)).toBe('low')
    expect(standing(of(0, 0, 4, 1), target, 5)).toBe('strong')
  })
  it('does not rate small samples, missing reps or missing targets', () => {
    expect(standing(of(4, 0, 0, 0), target, 5)).toBe('limited')
    expect(standing(of(0, 0, 0, 0), target, 5)).toBe('none')
    expect(standing(of(5, 0, 0, 0), undefined, 5)).toBe('unrated')
  })
  it('saves valid settings, rejects bad ones, and includes them in a backup', async () => {
    const good = { targets: { topspin: target }, minReps: 15 }
    await repo.saveSettings(good)
    for (const bad of [
      { targets: {}, minReps: 0 }, { targets: {}, minReps: NaN },
      { targets: { float: { low: 2, strong: 1 } }, minReps: 5 }, { targets: { float: { low: NaN, strong: 2 } }, minReps: 5 },
      { targets: { float: { low: 1, strong: 4 } }, minReps: 5 },
    ]) await expect(repo.saveSettings(bad)).rejects.toBeInstanceOf(ValidationError)
    expect((await repo.initialize()).settings).toEqual(good)
    const { data } = parseBackup(serializeBackup(await repo.exportData()))
    const other = new DexiePracticeRepository(`report-${crypto.randomUUID()}`)
    await other.initialize()
    await other.restoreData(data)
    expect((await other.initialize()).settings).toEqual(good)
  })
})

describe('summary CSV', () => {
  // Splits simple quoted CSV, enough for the made-up labels used here.
  const parse = (csv: string) =>
    csv.slice(1).trimEnd().split('\r\n').map((l) => [...`,${l}`.matchAll(/,("(?:[^"]|"")*"|[^,]*)/g)].map((m) => m[1]!))
  it('can be rebuilt from the rep CSV, apart from rows without reps', async () => {
    await practice('2026-10-01', [[0, 'float', 3], [0, 'float', 0], [1, 'topspin', 1], [0, 'topspin', 2]])
    const all = await repo.listBundles()
    const [header, ...rows] = parse(summaryCsv(all))
    expect(header).toEqual([...SUMMARY_COLUMNS])
    expect(rows).toHaveLength(6)
    const rebuilt = new Map<string, number[]>()
    for (const r of parse(repCsv(all[0]!)).slice(1)) {
      const key = `${r[2]}/${r[4]}/${r[6]}`
      const n = rebuilt.get(key) ?? [0, 0, 0, 0]
      n[Number(r[7])]! += 1
      rebuilt.set(key, n)
    }
    for (const r of rows) {
      const n = rebuilt.get(`${r[2]}/${r[4]}/${r[6]}`)
      if (r[11] === '0') {
        expect(n).toBeUndefined()
        expect(r.slice(12)).toEqual(['', '', ''])
      } else {
        expect(r.slice(7, 11).map(Number)).toEqual(n)
        expect(Number(r[12])).toBeCloseTo((n![1]! + 2 * n![2]! + 3 * n![3]!) / Number(r[11]), 12)
      }
    }
    expect(rows.filter((r) => r[11] !== '0')).toHaveLength(rebuilt.size)
  })
  it('can hold one serve type only', async () => {
    await practice('2026-10-01', [[0, 'float', 3]])
    expect(parse(reportCsv(await sessions(), await repo.listBundles(), 'topspin')).slice(1).every((r) => r[6] === 'topspin')).toBe(true)
  })
})
