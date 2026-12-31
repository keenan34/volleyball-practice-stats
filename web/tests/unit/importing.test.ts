import 'fake-indexeddb/auto'
import { beforeEach, describe, expect, it } from 'vitest'
import { buildHistory, duplicates, matchJersey, matchName, misfits, readPassing, sum } from '../../src/importing/passing'
import { addSince } from '../../src/importing/since'
import { readWorkbook } from '../../src/importing/xlsx'
import { buildSessions, filterSessions, readFilter, scoreSessions } from '../../src/reports/passing'
import { parseRoster } from '../../src/roster/parseRoster'
import { parseBackup, serializeBackup } from '../../src/storage/backup'
import { DexiePracticeRepository } from '../../src/storage/dexieRepository'
import type { Player } from '../../src/storage/types'
import Dexie from 'dexie'
import { statsCsv } from '../../src/exports/statsCsv'
import { efficiency, formatEfficiency, statRows, teamRow } from '../../src/reports/stats'
import { CURRENT, OLD, OTHER, workbook } from '../fixtures/workbook'

const player = (id: string, jersey: string, displayName: string, active = true): Player =>
  ({ id, jersey, displayName, active, teamId: 't', createdAt: '' })
const PLAYERS = [player('a', '4', 'Avery Stone'), player('j', '7', 'Jordan Pike')]
const MATCH = { names: { Avery: 'a', Jo: 'j' }, jerseys: { '4': 'a', '7': 'j' } }
const read = (...args: Parameters<typeof workbook>) => readPassing(readWorkbook(workbook(...args)))
const size = (h: ReturnType<typeof buildHistory>) => [h.reps.length, h.counts.reduce((n, c) => n + sum(c), 0)]

describe('reading the workbook', () => {
  it('reads totals by their grade headings', () => {
    const { totals } = read()
    expect(totals).toHaveLength(4)
    expect(totals[0]).toEqual({ name: 'Avery', serveType: 'float', counts: { n0: 0, n1: 1, n2: 2, n3: 3 }, sourceCell: 'B3' })
  })
  it('reads each old grade, and never invents a date', () => {
    const { grades } = read()
    expect(grades.map((g) => [g.sourceCell, g.jersey, g.serveType, g.grade, g.localDate])).toEqual([
      ['A3', '4', 'float', 3, '2026-10-06'], ['B3', '4', 'topspin', 0, '2026-10-06'], ['C3', '7', 'float', 2, '2026-10-06'],
      ['A4', '4', 'float', 2, '2026-10-06'], ['B4', '4', 'topspin', 2, '2026-10-06'],
      ['A7', '4', 'float', 1, null], ['D7', '7', 'topspin', 3, null],
    ])
  })
  it('reports what does not add up', () => {
    expect(read({ ...CURRENT, H4: 9 }, { ...OLD, C3: 7 }).issues).toEqual([
      'Stat Pass: Jo (Floats) shows 9 reps, but its grades add up to 3.',
      'Stat Pass Old: skipped 7 in C3, which is not a grade from 0 to 3.',
      'Stat Pass Old: 4F is typed as 2 reps in A5, but has 3 grades. Using the grades.',
      'Stat Pass Old: 4T is typed as 3 reps in B5, but has 2 grades. Using the grades.',
    ])
  })
  it('refuses other files and broken counts', () => {
    expect(() => readWorkbook(new TextEncoder().encode('hello'))).toThrow('not an Excel workbook')
    expect(() => readPassing(new Map([['Other', []]]))).toThrow('no Stat Pass tab')
    expect(() => read({ ...CURRENT, C3: 1.5 })).toThrow('not whole numbers')
  })
})

describe('matching and combining', () => {
  it('matches only when one player fits', () => {
    expect(matchName('Avery', PLAYERS)).toBe('a')
    expect(matchName('Jordy', PLAYERS)).toBe('j')
    expect(matchName('Jordan', [...PLAYERS, player('k', '9', 'Jordan Hale')])).toBeNull()
    expect(matchJersey('4', [player('x', '04', 'X')])).toBe('x')
    expect(matchJersey('4', [player('x', '4', 'X', false)])).toBeNull()
    expect(duplicates(read(), { names: { Avery: 'a', Jo: 'a' }, jerseys: {} })).toBe(true)
  })
  it('counts the old tab once when it fits, or adds both when asked', () => {
    const book = read()
    expect(misfits(book, MATCH)).toEqual([])
    expect(size(buildHistory(book, MATCH, 'x', true))).toEqual([7, 7])
    expect(size(buildHistory(book, MATCH, 'x', false))).toEqual([7, 14])
  })
  it('will not subtract an old tab that does not fit', () => {
    const book = read({ ...CURRENT, C3: 0 })
    expect(misfits(book, MATCH)).toEqual(['4 Float'])
    expect(() => buildHistory(book, MATCH, 'x', true)).toThrow('does not fit')
  })
  it('leaves out unmatched players', () => {
    expect(size(buildHistory(read(), { names: { Avery: 'a', Jo: null }, jerseys: { '4': 'a', '7': null } }, 'x', true))).toEqual([5, 5])
  })
  it('assigns an optional date only to undated reps, counts and stats', () => {
    const h = buildHistory(read(CURRENT, OLD, OTHER), { names: { Avery: 'a', Jo: 'j', 'Jo P': 'j' }, jerseys: MATCH.jerseys }, 'x', true, '2026-10-20')
    expect(h.reps.filter((r) => r.localDate === '2026-10-06')).toHaveLength(5)
    expect(h.reps.filter((r) => r.localDate === '2026-10-20')).toHaveLength(2)
    expect(h.counts.every((c) => c.localDate === '2026-10-20')).toBe(true)
    expect(h.stats.length).toBeGreaterThan(0)
    expect(h.stats.every((s) => s.localDate === '2026-10-20')).toBe(true)
    const sessions = buildSessions([], {
      batch: { id: 'b', fileName: 'x', importedAt: '' },
      reps: h.reps.map((r, i) => ({ ...r, id: `r${i}`, batchId: 'b' })),
      counts: h.counts.map((c, i) => ({ ...c, id: `c${i}`, batchId: 'b' })),
      stats: h.stats.map((s, i) => ({ ...s, id: `s${i}`, batchId: 'b' })),
    }, PLAYERS)
    expect(sessions.map((s) => s.localDate)).toEqual(['2026-10-06', '2026-10-20'])
  })
})

describe('importing a newer workbook for one date', () => {
  const FULL = { names: { Avery: 'a', Jo: 'j', 'Jo P': 'j' }, jerseys: MATCH.jerseys }
  const build = (other = OTHER, current = CURRENT) => buildHistory(read(current, OLD, other), FULL, 'x', true)
  const stored = (h: ReturnType<typeof buildHistory>) => {
    const tag = <T,>(list: T[]) => list.map((s, i) => ({ ...s, id: String(i), batchId: 'b' }))
    return { batch: { id: 'b', fileName: 'x', importedAt: '' }, reps: tag(h.reps), counts: tag(h.counts), stats: tag(h.stats) }
  }
  // Avery had 4 more in-system attacks and 5 more serves. Nobody passed.
  const NEWER = {
    ...OTHER,
    'Attacking Stats': { ...OTHER['Attacking Stats']!, C4: 8, E4: 18, K4: 7, M4: 12 },
    'Serve Stats': { ...OTHER['Serve Stats']!, C3: 3, E3: 15 },
  }
  const DAY = '2026-12-30'
  const on = (h: ReturnType<typeof buildHistory>, date: string) => h.stats.filter((s) => s.localDate === date).map((s) => [s.playerId, s.kind, s.context, s.good, s.bad, s.total])
  const added = [['a', 'attack', 'in', 2, 0, 4], ['a', 'serve', null, 1, 0, 5]]

  it('dates only the attacks and serves that are new, and no passing', () => {
    const { history, unsplit } = addSince(build(NEWER), stored(build()), DAY)
    expect(unsplit).toEqual([])
    expect(on(history, DAY)).toEqual(added)
    expect([...history.reps, ...history.counts].filter((r) => r.localDate === DAY)).toEqual([])
    expect(size(history)).toEqual(size(build()))
    const total = (h: typeof history) => h.stats.reduce((n, s) => n + s.total, 0)
    expect(total(history)).toBe(total(build(NEWER)))
    const day = buildSessions([], stored(history), PLAYERS).find((s) => s.localDate === DAY)
    expect(day).toMatchObject({ id: `excel-${DAY}`, passers: new Map() })
  })
  it('dates new passing only', () => {
    const { history } = addSince(build(OTHER, { ...CURRENT, C3: 5, H3: 8 }), stored(build()), DAY)
    expect(history.counts.filter((c) => c.localDate === DAY)).toMatchObject([{ playerId: 'a', serveType: 'float', n0: 0, n1: 0, n2: 0, n3: 2 }])
    expect(on(history, DAY)).toEqual([])
  })
  it('can be repeated, and later imports keep earlier dates', () => {
    const first = addSince(build(NEWER), stored(build()), DAY).history
    expect(on(addSince(build(NEWER), stored(first), DAY).history, DAY)).toEqual(added)
    expect(on(addSince(build(NEWER), stored(first), null).history, DAY)).toEqual(added)
    const later = addSince(build(NEWER), stored(first), '2027-01-05').history
    expect(on(later, DAY)).toEqual(added)
    expect(on(later, '2027-01-05')).toEqual([])
  })
  it('leaves out totals from a deleted day, but still finds what is new', () => {
    const first = stored(addSince(build(NEWER), stored(build()), DAY).history)
    const isDay = (s: { localDate?: string | null }) => s.localDate === DAY
    const plain = first.stats.filter(isDay).map(({ id: _, batchId: __, ...s }) => s)
    const after = { ...first, stats: first.stats.filter((s) => !isDay(s)), batch: { ...first.batch, removed: { reps: [], counts: [], stats: plain } } }
    const more = { ...NEWER, 'Serve Stats': { ...NEWER['Serve Stats']!, C3: 4, E3: 17 } }
    const { history, unsplit } = addSince(build(more), after, '2027-01-05')
    expect(unsplit).toEqual([])
    expect(on(history, DAY)).toEqual([])
    expect(on(history, '2027-01-05')).toEqual([['a', 'serve', null, 1, 0, 2]])
  })
  it('keeps a lowered total whole and undated', () => {
    const { history, unsplit } = addSince(build(), stored(build(NEWER)), DAY)
    expect(unsplit).toEqual(['a'])
    expect(on(history, DAY)).toEqual([])
    expect(history.stats.reduce((n, s) => n + s.total, 0)).toBe(build().stats.reduce((n, s) => n + s.total, 0))
  })
})

it('reads a roster page or a plain list', () => {
  expect(parseRoster('Players\n  Avery Stone - View Profile\n OH 6\'1" Club\n 4\n\n Avery Stone\n Full Bio\n Jo Pike - View Profile\n S\n 7\n')).toEqual([
    { displayName: 'Avery Stone', jersey: '4' }, { displayName: 'Jo Pike', jersey: '7' },
  ])
  expect(parseRoster('4 Avery Stone\n#7 - Jo Pike\nnotes')).toEqual([
    { displayName: 'Avery Stone', jersey: '4' }, { displayName: 'Jo Pike', jersey: '7' },
  ])
})

describe('stored history', () => {
  let repo: DexiePracticeRepository
  beforeEach(async () => {
    repo = new DexiePracticeRepository(`import-${crypto.randomUUID()}`)
    await repo.initialize()
  })
  const load = async () => {
    await repo.addPlayers([{ displayName: 'Avery Stone', jersey: '4' }, { displayName: 'Jordan Pike', jersey: '7' }], true)
    const players = await repo.listPlayers()
    const id = (jersey: string) => matchJersey(jersey, players)
    const book = read()
    await repo.saveHistory(buildHistory(book, { names: { Avery: id('4'), Jo: id('7') }, jerseys: { '4': id('4'), '7': id('7') } }, 'x.xlsx', true))
  }
  const sessions = async () => buildSessions(await repo.listBundles(), await repo.getHistory(), await repo.listPlayers())

  it('adds a roster once and retires the demo passers', async () => {
    await load()
    expect(await repo.addPlayers([{ displayName: 'avery stone', jersey: '4' }], true)).toBe(0)
    expect((await repo.listPlayers()).filter((p) => p.active).map((p) => p.displayName).sort()).toEqual(['Avery Stone', 'Jordan Pike'])
  })
  it('importing twice does not double the reps, and reports match the sheet', async () => {
    await load()
    await load()
    const all = await sessions()
    expect(scoreSessions(all, { serveType: 'float' }).reps).toBe(9)
    expect(scoreSessions(all, { serveType: 'topspin' }).reps).toBe(5)
    const dated = filterSessions(all, readFilter('from=2026-10-01'))
    expect(dated.map((s) => s.id)).toEqual(['excel-2026-10-06'])
    await repo.removeHistory()
    expect(await sessions()).toEqual([])
  })
  it('deletes one day, and importing the workbook again does not bring it back', async () => {
    await load()
    const [undated, dated] = await sessions()
    expect([undated!.id, dated!.id]).toEqual(['excel-undated', 'excel-2026-10-06'])
    await repo.removeHistoryDay('2026-10-06')
    expect((await sessions()).map((s) => s.id)).toEqual(['excel-undated'])
    await expect(repo.removeHistoryDay('2026-10-06')).rejects.toThrow('already deleted')
    // Another import of the same sheet, then a backup and restore, then one more.
    const again = async () => {
      const players = await repo.listPlayers()
      const id = (jersey: string) => matchJersey(jersey, players)
      const next = buildHistory(read(), { names: { Avery: id('4'), Jo: id('7') }, jerseys: { '4': id('4'), '7': id('7') } }, 'x.xlsx', true)
      await repo.saveHistory(addSince(next, (await repo.getHistory())!, '2026-12-30').history)
    }
    const left = scoreSessions(await sessions(), { serveType: 'float' }).reps
    await again()
    expect((await sessions()).map((s) => s.id)).toEqual(['excel-undated'])
    const backup = parseBackup(serializeBackup(await repo.exportData()))
    repo = new DexiePracticeRepository(`import-${crypto.randomUUID()}`)
    await repo.restoreData(backup.data)
    await again()
    expect(scoreSessions(await sessions(), { serveType: 'float' }).reps).toBe(left)
    // The totals without a date can go too, and nothing comes back.
    await repo.removeHistoryDay(null)
    await again()
    expect(await sessions()).toEqual([])
    expect((await repo.getHistory())!.stats).toEqual([])
    // Removing the whole import starts over.
    await repo.removeHistory()
    await load()
    expect(await sessions()).toHaveLength(2)
  })
  it('survives a backup, and version 1 backups still open', async () => {
    await load()
    const text = serializeBackup(await repo.exportData())
    const other = new DexiePracticeRepository(`import-${crypto.randomUUID()}`)
    await other.initialize()
    await other.restoreData(parseBackup(text).data)
    expect(await other.getHistory()).toEqual(await repo.getHistory())
    const v1 = JSON.parse(text)
    v1.version = 1
    for (const t of ['importBatches', 'historicalReps', 'historicalCounts', 'historicalStats']) delete v1.data[t]
    expect(parseBackup(JSON.stringify(v1)).data.historicalReps).toEqual([])
  })
})

describe('attacking, serving and short court', () => {
  const FULL = { names: { Avery: 'a', Jo: 'j', 'Jo P': 'j' }, jerseys: MATCH.jerseys }
  const full = (other = OTHER) => read(CURRENT, OLD, other)
  const history = () => {
    const h = buildHistory(full(), FULL, 'x', true)
    const tag = <T,>(list: T[]) => list.map((s, i) => ({ ...s, id: String(i), batchId: 'b' }))
    return { batch: { id: 'b', fileName: 'x', importedAt: '' }, reps: tag(h.reps), counts: tag(h.counts), stats: tag(h.stats) }
  }

  it('reads each table, treating blanks as zero and skipping empty rows', () => {
    const { stats, issues } = full()
    expect(issues.filter((i) => i.startsWith('Attacking'))).toEqual([])
    expect(stats.map((s) => [s.sourceCell, s.name, s.kind, s.context, s.good, s.bad, s.total])).toEqual([
      ['J4', 'Avery', 'attack', 'in', 5, 1, 8], ['J6', 'Jo P', 'attack', 'in', 1, 2, 4],
      ['B21', 'Avery', 'attack', 'medium', 1, 1, 4], ['J21', 'Avery', 'attack', 'out', 0, 1, 2],
      ['B3', 'Avery', 'serve', null, 2, 1, 10], ['B4', 'Jo P', 'serve', null, 0, 3, 5],
      ['B2', 'Avery', 'short-court', null, 3, 1, 4], ['B3', 'Jo P', 'short-court', null, 1, 3, 4],
    ])
  })
  it('reports totals that do not add up, and refuses impossible counts', () => {
    const attack = OTHER['Attacking Stats']!
    expect(full({ 'Attacking Stats': { ...attack, C4: 9 } }).issues).toContain('Attacking Stats: Avery’s total does not equal the three situations added together. Using the situations.')
    expect(() => full({ 'Attacking Stats': { ...attack, K4: 20 } })).toThrow('more results than attempts')
  })
  it('never matches a first name to someone with the wrong surname initial', () => {
    const list = [player('b', '7', 'Max Burns'), player('r', '1', 'Miles Reed'), player('e', '4', 'Quill Tran')]
    expect(matchName('Max B', list)).toBe('b')
    expect(matchName('Max R', list)).toBeNull()
    expect(matchName('QT', list)).toBe('e')
  })
  it('matches common first-name nicknames when unambiguous', () => {
    const list = [player('c', '1', 'John Carter'), player('b', '7', 'Jack Brooks'), player('v', '6', 'Michael Vance'), player('r', '9', 'Alex Robert')]
    expect(matchName('Jack C', list)).toBe('c')
    expect(matchName('Jack B', list)).toBe('b')
    expect(matchName('Jack Carter', list)).toBe('c')
    expect(matchName('Mike', list)).toBe('v')
    expect(matchName('Bob', list)).toBeNull()
    expect(matchName('Jack', [player('c', '1', 'John Carter'), player('d', '2', 'John Davis')])).toBeNull()
  })
  it('allows two spellings of a player in different tabs, but not in one table', () => {
    expect(duplicates(full(), FULL)).toBe(false)
    expect(duplicates(full(), { ...FULL, names: { Avery: 'j', Jo: 'j', 'Jo P': 'j' } })).toBe(true)
  })
  it('scores and ranks players', () => {
    const rows = statRows(history(), PLAYERS, 'attacking')
    expect(rows.map((r) => [r.label, r.all, formatEfficiency(efficiency(r.all))])).toEqual([
      ['Avery Stone', { good: 6, bad: 3, total: 14 }, '.214'], ['Jordan Pike', { good: 1, bad: 2, total: 4 }, '−.250'],
    ])
    expect(teamRow(rows).all).toEqual({ good: 7, bad: 5, total: 18 })
    expect(formatEfficiency(1)).toBe('1.000')
    expect(formatEfficiency(0)).toBe('.000')
    expect(statsCsv('attacking', rows).trim().split('\r\n')).toHaveLength(5)
  })
  it('keeps totals that an older version downloaded without understanding them', async () => {
    const name = `old-${crypto.randomUUID()}`
    const old = new Dexie(name)
    old.version(3).stores({ teams: 'id', bases: 'key', outbox: 'key' })
    await old.table('bases').put({ key: 'history', data: { stats: history().stats } })
    old.close()
    const repo = new DexiePracticeRepository(name, true)
    expect(await repo.db.historicalStats.count()).toBe(8)
  })
})

it('accepts only small JPEG photos', async () => {
  const repo = new DexiePracticeRepository(`photo-${crypto.randomUUID()}`)
  await repo.initialize()
  const [p] = await repo.listPlayers()
  const photo = 'data:image/jpeg;base64,/9j/4AAQ'
  await repo.updatePlayer(p!.id, { photo })
  expect(parseBackup(serializeBackup(await repo.exportData())).data.players.find((x) => x.id === p!.id)?.photo).toBe(photo)
  for (const bad of ['https://example.com/a.jpg', 'data:image/svg+xml;base64,AAAA', `${photo}${'A'.repeat(60_000)}`]) {
    await expect(repo.updatePlayer(p!.id, { photo: bad })).rejects.toThrow('cannot be used')
  }
})
