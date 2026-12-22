import 'fake-indexeddb/auto'
import { beforeEach, describe, expect, it } from 'vitest'
import { DrillRecorder } from '../../src/practice/recorder'
import { repCsv, repCsvFilename, csvField, plainText } from '../../src/exports/repCsv'
import { DexiePracticeRepository } from '../../src/storage/dexieRepository'
import { StaleRevisionError, ValidationError, type Operation, type PracticeBundle } from '../../src/storage/types'
import type { Grade } from '../../src/scoring/scoring'

let repo: DexiePracticeRepository
let start: PracticeBundle
let A: string, B: string

beforeEach(async () => {
  repo = new DexiePracticeRepository(`test-${crypto.randomUUID()}`)
  await repo.initialize()
  const players = await repo.listPlayers()
  A = players[0]!.id
  B = players[1]!.id
  start = await repo.createPractice({
    localDate: '2026-12-15', drillName: 'Serve receive', playerIds: [B, A], serveType: 'float',
  })
})
const load = async () => (await repo.getPractice(start.practice.id))!
const recorder = () => new DrillRecorder(repo, start.drills[0]!, start.receptions)
const createOp = (over: object = {}): Extract<Operation, { kind: 'create' }> => ({
  kind: 'create', operationId: crypto.randomUUID(), at: '2026-12-15T22:32:16.450Z',
  reception: {
    id: crypto.randomUUID(), drillId: start.drills[0]!.id, playerId: A, serveType: 'float', grade: 2,
    sequence: 1, capturedAt: '2026-12-15T22:32:16.450Z', revision: 1, voidedAt: null, ...over,
  },
})

describe('repository', () => {
  it('seeds three demo passers once', async () => {
    await repo.initialize()
    expect(await repo.listPlayers()).toHaveLength(3)
  })
  it('keeps the chosen lineup order and its labels after a rename', async () => {
    await repo.updatePlayer(A, { displayName: 'Renamed' })
    const { lineup } = (await load()).drills[0]!
    expect(lineup.map((e) => e.playerId)).toEqual([B, A])
    expect(lineup[1]!.label).toBe('Passer 08')
  })
  it('applies a retried create once', async () => {
    const op = createOp()
    expect(await repo.apply(op)).toBe('applied')
    expect(await repo.apply(op)).toBe('duplicate')
    expect((await load()).receptions).toHaveLength(1)
    expect(await repo.db.changes.count()).toBe(1)
  })
  it('does not revive a voided rep when its create is retried', async () => {
    const op = createOp()
    await repo.apply(op)
    const undo: Operation = {
      kind: 'void', operationId: crypto.randomUUID(), at: op.at, receptionId: op.reception.id, expectedRevision: 1,
    }
    await repo.apply(undo)
    expect(await repo.apply(op)).toBe('duplicate')
    expect(await repo.apply(undo)).toBe('duplicate')
    const [rep] = (await load()).receptions
    expect(rep).toMatchObject({ revision: 2, voidedAt: op.at })
    expect(await repo.db.changes.count()).toBe(2)
  })
  it('rejects a stale undo', async () => {
    const op = createOp()
    await repo.apply(op)
    await expect(repo.apply({
      kind: 'void', operationId: crypto.randomUUID(), at: op.at, receptionId: op.reception.id, expectedRevision: 7,
    })).rejects.toBeInstanceOf(StaleRevisionError)
  })
  it.each([{ grade: 4 }, { grade: null }, { serveType: 'jump' }, { playerId: 'stranger' }, { sequence: 0 }])(
    'rejects invalid rep %o and writes nothing', async (bad) => {
      await expect(repo.apply(createOp(bad))).rejects.toBeInstanceOf(ValidationError)
      expect(await repo.db.receptions.count()).toBe(0)
      expect(await repo.db.changes.count()).toBe(0)
    })
  it('rolls back the history entry when the rep cannot be written', async () => {
    await repo.apply(createOp())
    await expect(repo.apply(createOp())).rejects.toThrow() // same drill and sequence
    expect(await repo.db.changes.count()).toBe(1)
  })
  it('accepts no reps after finishing, and finishing twice is harmless', async () => {
    await repo.finishPractice(start.practice.id)
    const first = (await load()).practice.finishedAt
    await repo.finishPractice(start.practice.id)
    expect((await load()).practice.finishedAt).toBe(first)
    await expect(repo.apply(createOp())).rejects.toBeInstanceOf(ValidationError)
  })
})

describe('recorder', () => {
  it('stores rapid taps as separate reps in order', async () => {
    const r = recorder()
    await Promise.all(Array.from({ length: 40 }, () => r.record(A, 3)))
    const { receptions } = await load()
    expect(receptions.map((x) => x.sequence)).toEqual(Array.from({ length: 40 }, (_, i) => i + 1))
    expect(new Set(receptions.map((x) => x.id)).size).toBe(40)
    expect(r.getState()).toMatchObject({ unsaved: 0, error: null })
  })
  it('restores reps and serve type, and continues the sequence', async () => {
    const r = recorder()
    await r.record(A, 0)
    await r.setServeType('topspin')
    await r.record(B, 1)
    const saved = await load()
    const again = new DrillRecorder(repo, saved.drills[0]!, saved.receptions)
    expect(again.getState()).toMatchObject({ serveType: 'topspin', lastEntry: { playerId: B, grade: 1 } })
    await again.record(A, 2)
    expect((await load()).receptions.at(-1)).toMatchObject({ sequence: 3, serveType: 'topspin' })
  })
  it('undoes down to zero and then does nothing', async () => {
    const r = recorder()
    await r.record(A, 3)
    await r.record(B, 0)
    await r.undo()
    expect(r.getState().lastEntry).toMatchObject({ playerId: A })
    await r.undo()
    await r.undo()
    expect(r.getState().lastEntry).toBeNull()
    expect((await load()).receptions.every((x) => x.voidedAt)).toBe(true)
    expect(await repo.db.changes.count()).toBe(4)
  })
  it('undoes by sequence even if an older rep has a newer revision', async () => {
    const r = recorder()
    await r.record(A, 3)
    await r.record(B, 1)
    const saved = await load()
    saved.receptions[0]!.revision = 5
    const again = new DrillRecorder(repo, saved.drills[0]!, saved.receptions)
    await again.undo()
    expect(again.getState().lastEntry).toMatchObject({ playerId: A })
  })
  it('keeps failed writes in order and saves them on retry', async () => {
    let broken = true
    const flaky = {
      apply: (op: Operation) => (broken ? Promise.reject(new Error('disk full')) : repo.apply(op)),
    }
    const r = new DrillRecorder(flaky, start.drills[0]!, [])
    await r.record(A, 3)
    await r.record(B, 1)
    await r.undo()
    expect(r.getState()).toMatchObject({ unsaved: 3, error: 'disk full' })
    expect((await load()).receptions).toHaveLength(0)
    broken = false
    await r.retry()
    expect(r.getState()).toMatchObject({ unsaved: 0, error: null })
    expect((await load()).receptions.map((x) => [x.playerId, x.grade, x.voidedAt === null])).toEqual([
      [A, 3, true], [B, 1, false],
    ])
  })
  it('does not duplicate a rep when the write worked but the reply was lost', async () => {
    let lose = true
    const lossy = {
      apply: async (op: Operation) => {
        const result = await repo.apply(op)
        if (lose) { lose = false; throw new Error('lost reply') }
        return result
      },
    }
    const r = new DrillRecorder(lossy, start.drills[0]!, [])
    await r.record(A, 2)
    expect(r.getState().unsaved).toBe(1)
    await r.retry()
    expect(r.getState().unsaved).toBe(0)
    expect((await load()).receptions).toHaveLength(1)
  })
})

describe('rep CSV', () => {
  it('exports active reps only, in sequence', async () => {
    const r = recorder()
    for (const g of [3, 0, 2] as Grade[]) await r.record(A, g)
    await r.undo()
    const csv = repCsv(await load())
    expect(csv.charCodeAt(0)).toBe(0xfeff)
    const lines = csv.slice(1).trimEnd().split('\r\n')
    expect(lines).toHaveLength(3)
    expect(lines[0]).toContain('drill_name')
    expect(lines.slice(1).map((l) => l.split(',')[7])).toEqual(['3', '0'])
  })
  it('exports only a header for an empty practice', async () => {
    expect(repCsv(await load()).trimEnd().split('\r\n')).toHaveLength(1)
  })
  it('escapes separators and neutralizes formulas', () => {
    expect(csvField('a,"b"\nc')).toBe('"a,""b""\nc"')
    for (const bad of ['=1+1', '+1', '-1', '@x', ' =1']) expect(plainText(bad)).toBe(`'${bad}`)
    expect(plainText('Passer 08')).toBe('Passer 08')
  })
  it('names each export uniquely with date and ID', () => {
    const one = repCsvFilename(start, new Date('2026-12-15T22:00:00.001Z'))
    expect(one).toContain('2026-12-15')
    expect(one).toContain(start.practice.id)
    expect(one).not.toBe(repCsvFilename(start, new Date('2026-12-15T22:00:00.002Z')))
  })
})
