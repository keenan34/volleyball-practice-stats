import 'fake-indexeddb/auto'
import { beforeEach, describe, expect, it } from 'vitest'
import { DrillRecorder } from '../../src/practice/recorder'
import { repCsv, repCsvFilename, csvField, plainText } from '../../src/exports/repCsv'
import { backupFilename, parseBackup, serializeBackup } from '../../src/storage/backup'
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
  it('keeps position, height and class, trims them, and refuses long ones', async () => {
    await repo.updatePlayer(A, { position: ' OH/OPP ', height: `6'2"`, year: 'Fr.' })
    expect((await repo.listPlayers()).find((p) => p.id === A)).toMatchObject({ position: 'OH/OPP', height: `6'2"`, year: 'Fr.' })
    await expect(repo.updatePlayer(A, { position: 'a position that is long' })).rejects.toThrow('Keep position')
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
  it('takes a passer out and back in, keeps their reps, and always leaves one', async () => {
    const r = recorder()
    await r.record(A, 3)
    await r.togglePasser({ id: A, name: 'x', jersey: '' })
    expect((await load()).drills[0]!.lineup.map((e) => [e.playerId, e.active])).toEqual([[B, true], [A, false]])
    expect((await load()).receptions).toHaveLength(1)
    await expect(repo.apply(createOp({ sequence: 2 }))).rejects.toThrow('not in this drill')
    await r.togglePasser({ id: B, name: 'x', jersey: '' }) // The last one stays.
    expect((await load()).drills[0]!.lineup[0]!.active).toBe(true)
    await r.togglePasser({ id: A, name: 'x', jersey: '' })
    const late = await repo.addPlayer({ displayName: 'Late', jersey: '9' })
    await r.togglePasser({ id: late.id, name: 'Late', jersey: '9' })
    await r.record(late.id, 1)
    expect(r.getState().error).toBeNull()
    const { drills } = await load()
    expect(drills[0]!.lineup.map((e) => e.label)).toEqual(['Passer 12', 'Passer 08', 'Late'])
    await expect(repo.apply({ kind: 'set-lineup', operationId: 'x', at: '', drillId: drills[0]!.id, lineup: drills[0]!.lineup.slice(1) })).rejects.toThrow('missing')
    expect(parseBackup(serializeBackup(await repo.exportData())).data.receptions).toHaveLength(2)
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

describe('corrections', () => {
  const ops = async () => {
    const r = recorder()
    await r.record(A, 3)
    await r.record(B, 0)
    return r
  }
  it('corrects an older rep, keeps its place, and Undo still removes the latest', async () => {
    const r = await ops()
    const [first] = r.getState().reps
    await r.correct([first!.id], { playerId: B, grade: 1, serveType: 'topspin' })
    await r.undo()
    const { receptions } = await load()
    expect(receptions[0]).toMatchObject({ playerId: B, grade: 1, serveType: 'topspin', sequence: 1, revision: 2, voidedAt: null })
    expect(receptions[1]!.voidedAt).not.toBeNull()
    const history = await repo.history(first!.id)
    expect(history.map((c) => c.action)).toEqual(['create', 'correct'])
    expect(history[1]!.before).toMatchObject({ playerId: A, grade: 3 })
  })
  it('keeps a correction when the original create is retried late', async () => {
    const op = createOp()
    await repo.apply(op)
    const fix: Operation = {
      kind: 'correct', operationId: crypto.randomUUID(), at: op.at,
      targets: [{ receptionId: op.reception.id, expectedRevision: 1 }], patch: { grade: 0 },
    }
    await repo.apply(fix)
    expect(await repo.apply(op)).toBe('duplicate')
    expect(await repo.apply(fix)).toBe('duplicate')
    expect((await load()).receptions[0]).toMatchObject({ grade: 0, revision: 2 })
  })
  it('writes nothing when a correction changes nothing', async () => {
    const r = await ops()
    await r.correct([r.getState().reps[0]!.id], { grade: 3 })
    expect(await repo.db.changes.count()).toBe(2)
  })
  it('restores a removed rep', async () => {
    const r = await ops()
    await r.undo()
    await r.restore(r.getState().reps[1]!.id)
    expect((await load()).receptions[1]).toMatchObject({ voidedAt: null, revision: 3 })
    expect(r.getState().lastEntry).toMatchObject({ playerId: B })
  })
  it('fixes the serve type of the last reps as one action', async () => {
    const r = recorder()
    for (const g of [3, 2, 1, 0] as Grade[]) await r.record(A, g)
    await r.changeServeOfLast(3, 'topspin')
    const saved = await load()
    expect(saved.receptions.map((x) => x.serveType)).toEqual(['float', 'topspin', 'topspin', 'topspin'])
    expect(saved.drills[0]!.selectedServeType).toBe('topspin')
    const fixes = (await repo.db.changes.toArray()).filter((c) => c.action === 'correct')
    expect(fixes).toHaveLength(3)
    expect(new Set(fixes.map((c) => c.groupId)).size).toBe(1)
  })
  it('changes none of a group when one rep is stale', async () => {
    await ops()
    const reps = (await load()).receptions
    await expect(repo.apply({
      kind: 'correct', operationId: crypto.randomUUID(), at: new Date().toISOString(), patch: { serveType: 'topspin' },
      targets: [{ receptionId: reps[0]!.id, expectedRevision: 1 }, { receptionId: reps[1]!.id, expectedRevision: 9 }],
    })).rejects.toBeInstanceOf(StaleRevisionError)
    expect((await load()).receptions.every((x) => x.serveType === 'float')).toBe(true)
    expect(await repo.db.changes.count()).toBe(2)
  })
  it.each([{ grade: 7 }, { serveType: 'jump' }, { playerId: 'stranger' }])('rejects %o', async (patch) => {
    const op = createOp()
    await repo.apply(op)
    await expect(repo.apply({
      kind: 'correct', operationId: crypto.randomUUID(), at: op.at,
      targets: [{ receptionId: op.reception.id, expectedRevision: 1 }], patch: patch as never,
    })).rejects.toBeInstanceOf(ValidationError)
  })
})

describe('practice lifecycle', () => {
  it('keeps drills separate and in order', async () => {
    await recorder().record(A, 3)
    for (const name of ['Second', 'Third']) {
      const d = await repo.addDrill(start.practice.id, { drillName: name, playerIds: [B], serveType: 'float' })
      await new DrillRecorder(repo, d, []).record(B, 2)
    }
    const saved = await load()
    expect(saved.drills.map((d) => d.name)).toEqual(['Serve receive', 'Second', 'Third'])
    expect(saved.drills.map((d) => saved.receptions.filter((x) => x.drillId === d.id).length)).toEqual([1, 1, 1])
  })
  it('reopens a finished practice for changes', async () => {
    await repo.finishPractice(start.practice.id)
    await expect(repo.addDrill(start.practice.id, { drillName: 'X', playerIds: [A], serveType: 'float' })).rejects.toBeInstanceOf(ValidationError)
    await repo.reopenPractice(start.practice.id)
    await recorder().record(A, 1)
    expect(await load()).toMatchObject({ practice: { status: 'draft', finishedAt: null }, receptions: [{ grade: 1 }] })
  })
  it('discards only an unfinished practice, and leaves others alone', async () => {
    await recorder().record(A, 1)
    const other = await repo.createPractice({ localDate: '2026-12-16', drillName: 'Other', playerIds: [A], serveType: 'float' })
    await new DrillRecorder(repo, other.drills[0]!, []).record(A, 2)
    await repo.finishPractice(other.practice.id)
    await expect(repo.discardPractice(other.practice.id)).rejects.toBeInstanceOf(ValidationError)
    await repo.discardPractice(start.practice.id)
    expect(await repo.getPractice(start.practice.id)).toBeNull()
    expect([await repo.db.receptions.count(), await repo.db.changes.count(), await repo.db.drills.count()]).toEqual([1, 1, 1])
  })
  it('deletes only a finished practice, and leaves others alone', async () => {
    await recorder().record(A, 1)
    const other = await repo.createPractice({ localDate: '2026-12-16', drillName: 'Other', playerIds: [A], serveType: 'float' })
    await new DrillRecorder(repo, other.drills[0]!, []).record(A, 2)
    await expect(repo.deletePractice(other.practice.id)).rejects.toBeInstanceOf(ValidationError)
    await repo.finishPractice(other.practice.id)
    await repo.deletePractice(other.practice.id)
    expect(await repo.getPractice(other.practice.id)).toBeNull()
    expect((await load()).receptions).toHaveLength(1)
    expect([await repo.db.receptions.count(), await repo.db.changes.count(), await repo.db.drills.count()]).toEqual([1, 1, 1])
  })
})

describe('backup', () => {
  const fill = async () => {
    const r = recorder()
    await r.record(A, 3)
    await r.record(B, 0)
    await r.correct([r.getState().reps[0]!.id], { grade: 1 })
    await r.undo()
    return repo.exportData()
  }
  const fresh = async () => {
    const other = new DexiePracticeRepository(`test-${crypto.randomUUID()}`)
    await other.initialize()
    return other
  }
  it('restores onto a new device exactly, with voids, history and lineups', async () => {
    const data = await fill()
    const other = await fresh()
    expect(await other.restoreData(parseBackup(serializeBackup(data)).data)).toEqual({ added: 1, kept: 0 })
    expect(await other.exportData()).toEqual(data)
  })
  it('adds missing practices and never overwrites one already here', async () => {
    const data = await fill()
    await repo.db.practices.update(start.practice.id, { localDate: '2026-01-01' })
    expect(await repo.restoreData(data)).toEqual({ added: 0, kept: 1 })
    expect((await load()).practice.localDate).toBe('2026-01-01')
    expect(await repo.db.receptions.count()).toBe(2)
  })
  it('keeps a roster the coach already entered', async () => {
    const data = await fill()
    const other = await fresh()
    await other.addPlayer({ displayName: 'New here', jersey: '5' })
    await other.restoreData(data)
    expect((await other.listPlayers()).map((p) => p.displayName)).toContain('New here')
  })
  it('refuses damaged or foreign files', async () => {
    const good = JSON.parse(serializeBackup(await fill()))
    const broken = (change: (f: typeof good) => void) => {
      const copy = structuredClone(good)
      change(copy)
      return () => parseBackup(JSON.stringify(copy))
    }
    expect(() => parseBackup('not json')).toThrow(/not a practice stats backup/)
    expect(() => parseBackup('{}')).toThrow(/not a practice stats backup/)
    expect(broken((f) => { f.version = 5 })).toThrow(/newer version/)
    expect(broken((f) => { f.data.receptions[0].grade = 9 })).toThrow(/damaged/)
    expect(broken((f) => { f.data.receptions[0].playerId = 'x' })).toThrow(/damaged/)
    expect(broken((f) => { f.data.receptions[1].sequence = f.data.receptions[0].sequence })).toThrow(/damaged/)
    expect(broken((f) => { f.data.drills = [] })).toThrow(/damaged/)
    expect(broken((f) => { f.data.practices.push(f.data.practices[0]) })).toThrow(/damaged/)
    expect(broken((f) => { delete f.data.changes })).toThrow(/damaged/)
  })
  it('uses a filename that the repository ignores', () => {
    expect(backupFilename(new Date('2026-12-22T20:00:00.001Z'))).toBe('practice-stats-backup_20261222T200000001Z.json')
  })
})
