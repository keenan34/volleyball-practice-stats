import 'fake-indexeddb/auto'
import { describe, expect, it } from 'vitest'
import { assumed, buildLineupModel, choicesFor, GOALS, outOf100, place, replacements, scoreLineup, searchLineups, steady, unavailable, type LineupModel } from '../../src/lineups/lineupModel'
import { hittersIn, onCourt, rolesOf, serverIn, SPOTS } from '../../src/lineups/rotation'
import { buildSessions } from '../../src/reports/passing'
import { buildReport } from '../../src/reports/reportModel'
import { parseBackup, serializeBackup } from '../../src/storage/backup'
import { DexiePracticeRepository } from '../../src/storage/dexieRepository'
import type { AvailabilityStatus, Spots } from '../../src/storage/types'
import { season } from '../fixtures/season'

const id = (i: number) => `season-player-${i}`
const data = season()
const bundles = data.practices.map((practice) => {
  const drills = data.drills.filter((d) => d.practiceId === practice.id)
  return { practice, drills, receptions: data.receptions.filter((r) => drills.some((d) => d.id === r.drillId)) }
})
const history = { batch: data.importBatches[0]!, reps: [], counts: [], stats: data.historicalStats }
const report = buildReport({ chosen: buildSessions(bundles, history, data.players), history, players: data.players, settings: data.teams[0]!.settings! }, { sessionId: null, from: null, to: null, serveType: null } as never)
const model = (status: Record<number, AvailabilityStatus> = {}): LineupModel => buildLineupModel(report, new Map(Object.entries(status).map(([i, s]) => [id(Number(i)), s])))
const five: Spots = { S1: 's', OH1: 'a', MB1: 'm', O1: 'o', OH2: 'b', MB2: 'n', L: 'l' }
const six: Spots = { S1: 's', S2: 't', OH1: 'a', OH2: 'b', MB1: 'm', MB2: 'n', L: 'l' }
const all = [0, 1, 2, 3, 4, 5]

describe('rotations', () => {
  it('moves everyone one place clockwise, and comes back after six', () => {
    expect(onCourt('5-1', five, 0).map((c) => c.turn)).toEqual(['S1', 'OH1', 'MB1', 'O1', 'OH2', 'MB2'])
    // Position 2 rotates back to serve.
    for (const r of all) expect(onCourt('5-1', five, (r + 1) % 6)[0]!.turn).toBe(onCourt('5-1', five, r)[1]!.turn)
    expect(onCourt('5-1', five, 6)).toEqual(onCourt('5-1', five, 0))
    expect(all.map((r) => serverIn('5-1', r))).toEqual(['S1', 'OH1', 'MB1', 'O1', 'OH2', 'MB2'])
  })
  it('puts a 5-1 setter in the front row three times, with two hitters then', () => {
    const front = all.filter((r) => onCourt('5-1', five, r).some((c) => c.front && c.spot === 'S1'))
    expect(front).toHaveLength(3)
    for (const r of all) expect(hittersIn('5-1', five, r)).toHaveLength(front.includes(r) ? 2 : 3)
  })
  it('never lets the libero serve or play the front row', () => {
    for (const r of all) {
      const libero = onCourt('5-1', five, r).filter((c) => c.spot === 'L')
      expect(libero.length).toBeLessThanOrEqual(1)
      for (const c of libero) expect([5, 6]).toContain(c.position)
    }
  })
  it('keeps one back-row setter in a 6-2, and always three hitters', () => {
    for (const spots of [six, { ...six, O1: 'x', O2: 'y' }]) {
      for (const r of all) {
        const court = onCourt('6-2', spots, r)
        expect(court.filter((c) => !c.front && SPOTS[c.spot].role === 'S')).toHaveLength(1)
        expect(court.filter((c) => c.front && SPOTS[c.spot].role === 'S')).toHaveLength('O1' in spots ? 0 : 1)
        expect(hittersIn('6-2', spots, r)).toHaveLength(3)
      }
    }
  })
  it('reads roster positions', () => {
    expect([rolesOf('OH/OPP'), rolesOf('L/DS'), rolesOf('mb'), rolesOf(undefined), rolesOf('Coach')]).toEqual([['OH', 'OPP'], ['L'], ['MB'], [], []])
  })
  it('trades places when a player is already in the lineup', () => {
    expect(place(five, 'OH1', 'o')).toMatchObject({ OH1: 'o', O1: 'a' })
    expect(place(five, 'OH1', null)).not.toHaveProperty('OH1')
    expect(Object.values(place({ OH1: 'a' }, 'OH2', 'a'))).toEqual(['a'])
  })
})

describe('scores', () => {
  /** Ratings by hand, so every score can be checked on paper. */
  const hand = (() => {
    const m = structuredClone(model())
    const set = (i: number, serving: number, attacking: number, float: number, topspin: number) => {
      const r = m.candidates.get(id(i))!.ratings
      r.serving.value = serving; r.attacking.value = attacking; r.float.value = float; r.topspin.value = topspin
    }
    set(3, 0.1, 0, 0, 0); set(1, 0.2, 0.3, 2, 1); set(2, 0, 0.6, 0, 0); set(4, -0.1, 0.2, 0, 0); set(6, 0.1, 0.1, 2.5, 1.5); set(7, 0.3, 0.4, 0, 0); set(0, 9, 9, 3, 2)
    m.span.serving = [-0.1, 0.3]; m.span.attacking = [0, 0.6]
    return m
  })()
  const spots: Spots = { S1: id(3), OH1: id(1), MB1: id(2), O1: id(4), OH2: id(6), MB2: id(7), L: id(0) }
  it('match a worked example', () => {
    const s = scoreLineup(hand, '5-1', spots)
    expect(s.serving).toBeCloseTo((0.1 + 0.2 + 0 - 0.1 + 0.1 + 0.3) / 6)
    expect([s.float, s.topspin, s.receive]).toEqual([2.5, 1.5, 2])
    // Front rows: a m o, m o b, o b n, b n, n a, a m.
    const fronts = [1.1 / 3, 0.9 / 3, 0.7 / 3, 0.25, 0.35, 0.45]
    s.rotations.forEach((r, i) => expect(r.hit).toBeCloseTo(fronts[i]!))
    expect(s.hitting).toBeCloseTo(fronts.reduce((a, b) => a + b) / 6)
    expect(s.weakest).toBe(3) // The opposite serves worst, in front of two hitters.
  })
  it('wait for a full lineup, one measure at a time', () => {
    const s = scoreLineup(hand, '5-1', { ...spots, L: undefined } as Spots)
    expect(s.receive).toBeNull()
    expect(s.serving).not.toBeNull()
    expect(scoreLineup(hand, '5-1', {}).weakest).toBeNull()
  })
  it('pull a few lucky swings toward the team', () => {
    expect(steady(1, 2, 0.25, 20)).toBeCloseTo(7 / 22)
    expect(steady(0.4, 200, 0.25, 20)).toBeGreaterThan(steady(1, 2, 0.25, 20))
    const m = model()
    const never = m.candidates.get(id(5))! // Never passed, so counts as average and says so.
    expect(never.ratings.float).toEqual({ value: report.boards.float.average, evidence: 'missing' })
  })
  it('name everyone counted as average because nothing was recorded', () => {
    const m = structuredClone(model())
    for (const c of m.candidates.values()) for (const r of Object.values(c.ratings)) r.evidence = 'qualified'
    m.candidates.get(id(3))!.ratings.serving.evidence = 'missing'
    m.candidates.get(id(3))!.ratings.attacking.evidence = 'missing' // A 5-1 setter does not attack.
    m.candidates.get(id(0))!.ratings.topspin.evidence = 'missing'
    const name = (i: number) => m.candidates.get(id(i))!.player.name
    expect(assumed(m, '5-1', spots)).toEqual([{ label: 'serve', names: [name(3)] }, { label: 'passing', names: [name(0)] }])
  })
  it('reach from 0 to 100', () => {
    expect([outOf100(1, [1, 3]), outOf100(3, [1, 3]), outOf100(9, [1, 3]), outOf100(2, [2, 2]), outOf100(null, [1, 3])]).toEqual([0, 100, 100, 100, null])
  })
})

describe('suggestions', () => {
  const m = model()
  it.each(['5-1', '6-2'] as const)('fill every spot of a %s with people who play it', (system) => {
    const { best, problem } = searchLineups(m, system)
    expect(problem).toBeNull()
    for (const { goal } of GOALS) {
      const entries = Object.entries(best![goal])
      expect(entries).toHaveLength(system === '5-1' ? 7 : 9)
      expect(new Set(entries.map(([, p]) => p)).size).toBe(entries.length)
      for (const [spot, p] of entries) expect(m.candidates.get(p)!.roles).toContain(SPOTS[spot as keyof typeof SPOTS].role)
    }
  })
  it('match a slow check of every serving and receiving choice', () => {
    const { best } = searchLineups(m, '5-1')
    const list = [...m.candidates.values()]
    const of = (role: string) => list.filter((c) => c.roles.includes(role as never))
    let [serving, receive] = [-Infinity, -Infinity]
    for (const s of of('S')) for (const a of of('OH')) for (const b of of('OH')) for (const x of of('MB')) for (const y of of('MB')) for (const o of of('OPP')) for (const l of of('L')) {
      const team = [s, a, b, x, y, o, l]
      if (new Set(team).size < 7) continue
      serving = Math.max(serving, [s, a, b, x, y, o].reduce((n, c) => n + c.ratings.serving.value, 0) / 6)
      receive = Math.max(receive, [a, b, l].reduce((n, c) => n + c.ratings.float.value + c.ratings.topspin.value, 0) / 6)
    }
    expect(scoreLineup(m, '5-1', best!.serving).serving).toBeCloseTo(serving)
    expect(scoreLineup(m, '5-1', best!.receive).receive).toBeCloseTo(receive)
  })
  it('choose the order whose weakest rotation is strongest', () => {
    const spots = searchLineups(m, '5-1').best!.balanced
    const low = (s: Spots) => { const x = scoreLineup(m, '5-1', s); return x.rotations[x.weakest!]!.strength! }
    for (const other of [place(spots, 'OH1', spots.OH2!), place(spots, 'MB1', spots.MB2!)]) expect(low(spots)).toBeGreaterThanOrEqual(low(other) - 1e-9)
  })
  it('never use someone who is out, and use limited players only when asked', () => {
    const best = searchLineups(m, '5-1').best!.balanced
    const setter = Number(best.S1!.split('-').at(-1))
    for (const status of ['out', 'limited'] as const) {
      const hurt = model({ [setter]: status })
      for (const limited of [false, true]) {
        const used = Object.values(searchLineups(hurt, '5-1', limited).best!).flatMap((s) => Object.values(s))
        expect(used.includes(best.S1!)).toBe(status === 'limited' && limited)
      }
    }
  })
  it('say what is missing', () => {
    expect(searchLineups(model({ 3: 'out', 8: 'out', 13: 'out' }), '5-1').problem).toBe('Not enough available players: 0 of 1 setter.')
    expect(searchLineups(model({ 3: 'out', 8: 'out' }), '6-2').problem).toContain('1 of 2 setters')
    expect(searchLineups(buildLineupModel({ ...report, roster: [] }, new Map()), '5-1').best).toBeNull()
  })
  it('offer replacements who play the position, can play, and are not already in', () => {
    const { best, range } = searchLineups(m, '5-1')
    const spots = best!.balanced
    const hurt = model({ [Number(spots.L!.split('-').at(-1))]: 'out' })
    expect(unavailable(hurt, '5-1', spots)).toEqual(['L'])
    expect(unavailable(hurt, '5-1', { ...spots, L: 'gone' })).toEqual(['L'])
    const next = replacements(hurt, '5-1', spots, 'L', range)
    expect(next.length).toBeGreaterThan(0)
    for (const c of next) { expect(c.roles).toContain('L'); expect(c.status).toBeNull(); expect(Object.values(spots)).not.toContain(c.player.id) }
    expect(choicesFor(hurt, '5-1', spots, 'L', range).at(-1)!.candidate.status).toBe('out')
  })
  it('stay quick with a big roster', () => {
    const big = { ...m, candidates: new Map([...m.candidates, ...[...m.candidates].map(([k, c]) => [`${k}x`, { ...c, player: { ...c.player, id: `${k}x` } }] as const)].slice(0, 25)) }
    const start = performance.now()
    searchLineups(big, '5-1')
    expect(performance.now() - start).toBeLessThan(1500)
  })
})

describe('saving', () => {
  it('keeps lineups and who can play, through a backup too', async () => {
    const repo = new DexiePracticeRepository(`lineup-${crypto.randomUUID()}`)
    await repo.initialize()
    const [p] = await repo.listPlayers()
    await repo.saveLineup({ id: 'x', name: ' Serving six ', system: '5-1', spots: { S1: p!.id } })
    await repo.setAvailability(p!.id, 'out')
    await expect(repo.saveLineup({ id: 'y', name: ' ', system: '5-1', spots: {} })).rejects.toThrow('Name')
    await expect(repo.saveLineup({ id: 'y', name: 'Twice', system: '5-1', spots: { S1: 'a', L: 'a' } })).rejects.toThrow('cannot be saved')
    const { data: copy } = parseBackup(serializeBackup(await repo.exportData()))
    expect(copy.lineups).toMatchObject([{ name: 'Serving six', spots: { S1: p!.id } }])
    const other = new DexiePracticeRepository(`lineup-${crypto.randomUUID()}`)
    await other.initialize()
    await other.restoreData(copy)
    expect(await other.listAvailability()).toMatchObject([{ id: p!.id, status: 'out' }])
    await repo.setAvailability(p!.id, null)
    expect(await repo.listAvailability()).toEqual([])
    const old = JSON.parse(serializeBackup(await repo.exportData()))
    old.version = 3; delete old.data.lineups; delete old.data.availability
    expect(parseBackup(JSON.stringify(old)).data.lineups).toEqual([])
  })
})
