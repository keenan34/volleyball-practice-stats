import 'fake-indexeddb/auto'
import { beforeEach, describe, expect, it } from 'vitest'
import { SyncEngine, type WhenIdle } from '../../src/cloud/sync'
import { areaOf, Offline, type CloudArea, type CloudDoc, type CloudStore } from '../../src/cloud/types'
import type { Grade } from '../../src/scoring/scoring'
import { DexiePracticeRepository, practiceKey } from '../../src/storage/dexieRepository'
import { syntheticReport } from '../fixtures/scoutingReport'

/** Behaves like Firestore: versions, a server clock, and refusal of stale saves. */
class FakeServer implements CloudStore {
  docs = new Map<string, CloudDoc>()
  clock = 0
  offline = false
  beforePut: (() => Promise<void>) | null = null
  loseReply = false
  puts = 0
  private online() { if (this.offline) throw new Offline('offline') }
  async changedSince(time: string | null, area: CloudArea) {
    this.online()
    return structuredClone([...this.docs.values()].filter((d) => areaOf(d.key) === area && (!time || d.updatedAt > time)).sort((a, b) => a.updatedAt.localeCompare(b.updatedAt)))
  }
  async get(key: string) { this.online(); return structuredClone(this.docs.get(key) ?? null) }
  async put(key: string, expected: number, deleted: boolean, data: unknown) {
    this.online()
    const hook = this.beforePut
    this.beforePut = null
    await hook?.()
    if ((this.docs.get(key)?.version ?? 0) !== expected) return false
    this.puts++
    this.docs.set(key, { key, version: expected + 1, updatedAt: String(++this.clock).padStart(6, '0'), updatedBy: 'x', deleted, data: structuredClone(data) })
    if (this.loseReply) { this.loseReply = false; throw new Offline('reply lost') }
    return true
  }
}

const idle: WhenIdle = async (_, run) => { await run(); return true }
let server: FakeServer
async function device(whenIdle = idle) {
  const repo = new DexiePracticeRepository(`sync-${crypto.randomUUID()}`, true)
  await repo.initialize()
  const engine = new SyncEngine(repo, server, whenIdle)
  return { repo, engine, sync: () => engine.run() }
}
type Device = Awaited<ReturnType<typeof device>>

let clock = 0
const at = () => new Date(Date.UTC(2026, 0, 1) + ++clock * 1000).toISOString()
async function rep({ repo }: Device, practiceId: string, grade: Grade, sequence: number) {
  const { drills } = (await repo.getPractice(practiceId))!
  const reception = {
    id: crypto.randomUUID(), drillId: drills[0]!.id, playerId: drills[0]!.lineup[0]!.playerId, serveType: 'float' as const,
    grade, sequence, capturedAt: at(), revision: 1, voidedAt: null,
  }
  await repo.apply({ kind: 'create', operationId: crypto.randomUUID(), at: at(), reception })
  return reception
}
const correct = ({ repo }: Device, receptionId: string, expectedRevision: number, grade: Grade) =>
  repo.apply({ kind: 'correct', operationId: crypto.randomUUID(), at: at(), targets: [{ receptionId, expectedRevision }], patch: { grade } })
const grades = async ({ repo }: Device, id: string) => (await repo.getPractice(id))!.receptions.map((r) => r.grade)

let a: Device
let b: Device
let id: string
beforeEach(async () => {
  server = new FakeServer()
  a = await device()
  b = await device()
  const player = await a.repo.addPlayer({ displayName: 'Avery', jersey: '4' })
  id = (await a.repo.createPractice({ localDate: '2026-01-01', drillName: 'D', playerIds: [player.id], serveType: 'float' })).practice.id
  await rep(a, id, 3, 1)
  await a.sync()
  await b.sync()
})

describe('sync', () => {
  it('gives a second device exactly the saved data', async () => {
    const strip = async (d: Device) => {
      const data = await d.repo.exportData()
      return { ...data, teams: data.teams }
    }
    expect(await strip(b)).toEqual(await strip(a))
    expect(await a.engine.pending()).toBe(0)
  })
  it('does nothing when nothing changed', async () => {
    const puts = server.puts
    await a.sync()
    expect((await a.sync()).changed).toBe(false)
    expect((await b.sync()).changed).toBe(false)
    expect(server.puts).toBe(puts)
  })
  it('keeps recording offline and uploads later', async () => {
    server.offline = true
    await rep(a, id, 2, 2)
    await expect(a.sync()).rejects.toThrow(Offline)
    expect(await a.engine.pending()).toBe(1)
    server.offline = false
    await a.sync()
    await b.sync()
    expect(await grades(b, id)).toEqual([3, 2])
  })
  it('does not duplicate reps when the reply is lost', async () => {
    await rep(a, id, 2, 2)
    server.loseReply = true
    await expect(a.sync()).rejects.toThrow(Offline)
    await a.sync()
    await b.sync()
    expect(await grades(b, id)).toEqual([3, 2])
    expect(await a.engine.pending()).toBe(0)
  })
  it('keeps both devices’ reps, even in the same position', async () => {
    await rep(a, id, 1, 2)
    await rep(b, id, 0, 2)
    await a.sync()
    await b.sync()
    await a.sync()
    expect(await grades(a, id)).toEqual([3, 1, 0])
    expect(await grades(b, id)).toEqual([3, 1, 0])
    expect((await a.repo.getPractice(id))!.receptions.map((r) => r.sequence)).toEqual([1, 2, 3])
  })
  it('keeps passers added on both devices, with their reps', async () => {
    const late = await Promise.all([a, b].map((d, i) => d.repo.addPlayer({ displayName: `Late ${i}`, jersey: String(i) })))
    for (const [i, d] of [a, b].entries()) {
      const drill = (await d.repo.getPractice(id))!.drills[0]!
      await d.repo.apply({
        kind: 'set-lineup', operationId: crypto.randomUUID(), at: at(), drillId: drill.id,
        lineup: [...drill.lineup, { playerId: late[i]!.id, label: 'Late', jersey: '', active: true }],
      })
      await d.repo.apply({ kind: 'create', operationId: crypto.randomUUID(), at: at(), reception: { id: crypto.randomUUID(), drillId: drill.id, playerId: late[i]!.id, serveType: 'float', grade: 1, sequence: 2, capturedAt: at(), revision: 1, voidedAt: null } })
    }
    await a.sync()
    await b.sync()
    await a.sync()
    for (const d of [a, b]) {
      const p = (await d.repo.getPractice(id))!
      expect(p.drills[0]!.lineup.map((e) => e.playerId)).toEqual(expect.arrayContaining(late.map((x) => x.id)))
      expect(p.receptions).toHaveLength(3)
    }
  })
  it('shares lineups and who can play, and combines two coaches’ work', async () => {
    const player = (await a.repo.listPlayers())[0]!
    await a.repo.saveLineup({ id: 'one', name: 'One', system: '5-1', spots: { S1: player.id } })
    await a.sync()
    await b.sync()
    expect(await b.repo.listLineups()).toHaveLength(1)
    await b.repo.setAvailability(player.id, 'out')
    await b.repo.saveLineup({ id: 'two', name: 'Two', system: '6-2', spots: {} })
    await a.repo.deleteLineup('one')
    await b.sync()
    await a.sync()
    await b.sync()
    for (const d of [a, b]) {
      expect((await d.repo.listLineups()).map((l) => l.name)).toEqual(['Two'])
      expect(await d.repo.listAvailability()).toMatchObject([{ id: player.id, status: 'out' }])
      expect(await d.engine.pending()).toBe(0)
    }
  })
  it('shares an opponent with every device, and combines two coaches’ notes', async () => {
    const shot = { skill: 'attack' as const, player: 'Team', category: 'Go', phase: 'all' as const, rotation: null, x1: 90, y1: 45, x2: 15.5, y2: 85, outcome: 'kill' as const }
    const report = { ...syntheticReport(), shots: [shot], notes: ['One', 'Two'] }
    await a.repo.saveScoutingReport(report)
    await a.sync()
    expect((await b.sync()).changed).toBe(true)
    expect(await b.repo.listScoutingReports()).toMatchObject([{ teamName: 'Northside College', shots: [shot], notes: ['One', 'Two'] }])
    await a.repo.changeScoutingNotes(report.id, (n) => [...n, 'From A'])
    await b.repo.changeScoutingNotes(report.id, (n) => [...n.filter((x) => x !== 'One'), 'From B'])
    // A newer import on one device keeps the notes from both.
    await b.repo.saveScoutingReport({ ...report, importedAt: '2026-06-01T00:00:00.000Z', matchCount: 20, notes: ['Automatic'] })
    for (const d of [a, b, a]) await d.sync()
    for (const d of [a, b]) {
      expect(await d.repo.listScoutingReports()).toMatchObject([{ matchCount: 20 }])
      expect((await d.repo.listScoutingReports())[0]!.notes.sort()).toEqual(['From A', 'From B', 'Two'])
      expect(await d.engine.pending()).toBe(0)
    }
    const puts = server.puts
    for (const d of [a, b]) await d.sync()
    expect(server.puts).toBe(puts)
    await a.repo.deleteScoutingReport(report.id)
    await a.sync()
    await b.sync()
    expect(await b.repo.listScoutingReports()).toEqual([])
    // Importing it again brings it back everywhere.
    await b.repo.saveScoutingReport(report)
    await b.sync()
    await a.sync()
    expect(await a.repo.listScoutingReports()).toHaveLength(1)
  })
  it('keeps the newer opponent roster, even when another device imports the report again', async () => {
    const report = syntheticReport()
    const roster = (season: string) => ({ season, players: [{ jersey: '1', name: 'Test Bravo', position: 'L', height: '', year: 'So.' }] })
    await a.repo.saveScoutingReport(report)
    await a.sync()
    await b.sync()
    await a.repo.saveOpponentRoster(report.id, roster('2027'))
    await b.repo.saveScoutingReport({ ...report, importedAt: '2026-06-01T00:00:00.000Z', matchCount: 20 })
    for (const d of [a, b, a]) await d.sync()
    for (const d of [a, b]) {
      expect(await d.repo.listScoutingReports()).toMatchObject([{ matchCount: 20, roster: roster('2027') }])
      expect(await d.engine.pending()).toBe(0)
    }
  })
  it('shares our names for set calls, and combines two coaches’ changes', async () => {
    await a.repo.renameSets([{ id: 'Go', name: 'Shoot' }, { id: 'Hut', name: 'High' }])
    await a.sync()
    expect((await b.sync()).changed).toBe(true)
    await a.repo.renameSets([{ id: 'Go', name: '' }])
    await b.repo.renameSets([{ id: 'Bic', name: ' Pipe ' }])
    for (const d of [a, b, a]) await d.sync()
    for (const d of [a, b]) {
      expect((await d.repo.listSetNames()).map((n) => `${n.id}=${n.name}`).sort()).toEqual(['Bic=Pipe', 'Hut=High'])
      expect(await d.engine.pending()).toBe(0)
    }
    await expect(a.repo.renameSets([{ id: 'Go', name: 'x'.repeat(25) }])).rejects.toThrow('24 characters')
  })
  it('finds lineups older than the newest practice, as an updated device must', async () => {
    await a.repo.saveLineup({ id: 'one', name: 'One', system: '5-1', spots: {} })
    await a.sync()
    await rep(a, id, 2, 2)
    await a.sync()
    // This device last read before lineups existed, but has since seen the later practice.
    const plans = server.changedSince.bind(server)
    server.changedSince = async (time, area) => (area === 'plans' ? [] : plans(time, area))
    await b.sync()
    server.changedSince = plans
    await b.sync()
    expect(await b.repo.listLineups()).toHaveLength(1)
  })
  it('still uploads practices when lineups are refused', async () => {
    const plans = server.changedSince.bind(server)
    server.changedSince = async (time, area) => { if (area === 'plans') throw new Error('refused'); return plans(time, area) }
    await rep(a, id, 1, 2)
    await expect(a.sync()).rejects.toThrow('refused')
    expect(await a.engine.pending()).toBe(0)
  })
  it('takes the later of two edits to one rep, and logs both', async () => {
    const [r] = (await a.repo.getPractice(id))!.receptions
    await correct(a, r!.id, 1, 0)
    await correct(b, r!.id, 1, 2)
    await b.sync()
    await a.sync()
    await b.sync()
    expect(await grades(a, id)).toEqual([2])
    expect(await grades(b, id)).toEqual([2])
    expect(await a.repo.history(r!.id)).toHaveLength(3)
  })
  it('uploads an edit made while an upload is running', async () => {
    await rep(a, id, 2, 2)
    server.beforePut = async () => void (await rep(a, id, 1, 3))
    await a.sync()
    expect(await a.engine.pending()).toBe(1)
    await a.sync()
    await b.sync()
    expect(await grades(b, id)).toEqual([3, 2, 1])
  })
  it('does not miss a document saved between a pull and a clash', async () => {
    await rep(a, id, 2, 2)
    const c = await device()
    await c.sync()
    server.beforePut = async () => {
      await c.repo.addPlayer({ displayName: 'Casey', jersey: '9' })
      await c.sync()
      await rep(c, id, 0, 3)
      await c.sync()
    }
    await a.sync()
    await a.sync()
    expect((await a.repo.listPlayers()).map((p) => p.displayName)).toContain('Casey')
    expect(await grades(a, id)).toEqual([3, 2, 0])
  })
  it('never changes a practice while it is being recorded', async () => {
    let busy = true
    const d = await device(async (_, run) => { if (busy) return false; await run(); return true })
    busy = false
    await d.sync()
    busy = true
    await rep(a, id, 2, 2)
    await a.sync()
    await rep(d, id, 1, 2)
    expect((await d.sync()).waiting).toBeGreaterThan(0)
    expect(await grades(d, id)).toEqual([3, 1])
    busy = false
    await d.sync()
    expect((await grades(d, id)).sort()).toEqual([1, 2, 3])
  })
  it('removes a discarded practice elsewhere, unless someone added to it', async () => {
    await a.repo.discardPractice(id)
    await rep(b, id, 2, 2)
    await a.sync()
    await b.sync()
    await a.sync()
    expect(await grades(a, id)).toEqual([3, 2])
    await a.repo.discardPractice(id)
    await a.sync()
    await b.sync()
    expect(await b.repo.getPractice(id)).toBeNull()
  })
  it('removes a deleted finished practice elsewhere', async () => {
    await a.repo.finishPractice(id)
    await a.sync()
    await b.sync()
    await a.repo.deletePractice(id)
    await a.sync()
    await b.sync()
    expect(await b.repo.getPractice(id)).toBeNull()
    expect(await a.engine.pending()).toBe(0)
  })
  it('never uploads a practice discarded before its first upload', async () => {
    const [p] = await a.repo.listPlayers()
    const x = await a.repo.createPractice({ localDate: '2026-01-02', drillName: 'X', playerIds: [p!.id], serveType: 'float' })
    await a.repo.discardPractice(x.practice.id)
    await a.sync()
    expect(server.docs.has(practiceKey(x.practice.id))).toBe(false)
    expect(await a.engine.pending()).toBe(0)
  })
  it('combines roster edits by player', async () => {
    const [p] = await a.repo.listPlayers()
    await a.repo.updatePlayer(p!.id, { jersey: '5' })
    await b.repo.addPlayer({ displayName: 'Jo', jersey: '7' })
    await a.sync()
    await b.sync()
    await a.sync()
    for (const d of [a, b]) expect((await d.repo.listPlayers()).map((x) => x.jersey)).toEqual(['5', '7'])
  })
  it('refuses damaged server data and keeps what is here', async () => {
    const doc = server.docs.get(practiceKey(id))!
    const bad = structuredClone(doc.data) as { receptions: { grade: number }[] }
    bad.receptions[0]!.grade = 9
    await server.put(doc.key, doc.version, false, bad)
    await expect(b.sync()).rejects.toThrow('damaged')
    expect(await grades(b, id)).toEqual([3])
  })
})

it('does not queue anything when the app is not signed in', async () => {
  const repo = new DexiePracticeRepository(`local-${crypto.randomUUID()}`)
  await repo.initialize()
  await repo.addPlayer({ displayName: 'Avery', jersey: '4' })
  expect(await repo.db.outbox.count()).toBe(0)
})
