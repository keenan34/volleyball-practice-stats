import { parseBackup, serializeBackup } from '../storage/backup'
import { LINEUPS_KEY, practiceKey, type BaseEntry, type DexiePracticeRepository } from '../storage/dexieRepository'
import { isScoutingKey, mergeScouting, packReport, unpackReport, type ScoutingData } from '../scouting/sharing'
import { isSetName, SET_NAMES_KEY, type SetNamesData } from '../scouting/setNames'
import type { BackupData } from '../storage/types'
import { mergeHistory, mergeLineups, mergePractice, mergeRoster, mergeSetNames, same } from './merge'
import { areaOf, Offline, type CloudArea, type CloudDoc, type CloudStore, type HistoryData, type LineupData, type PracticeData, type RosterData } from './types'

const EMPTY: BackupData = {
  teams: [], players: [], practices: [], drills: [], receptions: [], changes: [],
  importBatches: [], historicalReps: [], historicalCounts: [], historicalStats: [], lineups: [], availability: [],
}

/** Runs only if nothing is recording into the practice. Returns false if something is. */
export type WhenIdle = (practiceId: string, run: () => Promise<void>) => Promise<boolean>

export interface SyncResult {
  /** Local data changed, so open screens should reload. */
  changed: boolean
  /** Practices waiting because they are being recorded here. */
  waiting: number
}

const idOf = (key: string) => (key.startsWith('practice-') ? key.slice('practice-'.length) : null)
// Firestore cannot store undefined, and a missing field means the same thing here.
const plain = <T,>(value: T): T => JSON.parse(JSON.stringify(value)) as T

/**
 * Keeps the device and the server the same. The device is always the working copy, so
 * recording never waits for the network.
 */
export class SyncEngine {
  private readonly db

  constructor(
    repository: DexiePracticeRepository,
    private readonly store: CloudStore,
    private readonly whenIdle: WhenIdle,
  ) {
    this.db = repository.db
  }

  pending(): Promise<number> {
    return this.db.outbox.count()
  }

  async run(): Promise<SyncResult> {
    const result: SyncResult = { changed: false, waiting: 0 }
    await this.pull('docs', result)
    // One document the server refuses must not hold up the others.
    let failure: unknown
    for (const area of ['plans', 'scouting', 'names'] as const) {
      try {
        await this.pull(area, result)
      } catch (e) {
        if (e instanceof Offline) throw e
        failure ??= e
      }
    }
    for (const { key } of await this.db.outbox.toArray()) {
      try {
        await this.push(key, result)
      } catch (e) {
        if (e instanceof Offline) throw e
        failure ??= e
      }
    }
    if (failure) throw failure
    return result
  }

  private async pull(area: CloudArea, result: SyncResult): Promise<void> {
    const known = new Map((await this.db.bases.toArray()).filter((b) => areaOf(b.key) === area).map((b) => [b.key, b]))
    const since = [...known.values()].reduce<string | null>((max, b) => (b.updatedAt && (max === null || b.updatedAt > max) ? b.updatedAt : max), null)
    // Oldest first. If one must wait, stop there so the next pull starts from it again.
    for (const doc of await this.store.changedSince(since, area)) {
      if (doc.version <= (known.get(doc.key)?.version ?? 0) && known.get(doc.key)?.updatedAt === doc.updatedAt) continue
      if (!(await this.receive(doc, result))) return
    }
  }

  /** Brings one server document in, combining it with any changes not yet uploaded. */
  private async receive(doc: CloudDoc, result: SyncResult): Promise<boolean> {
    const base = await this.db.bases.get(doc.key)
    // Our own upload coming back. Only its time is new.
    if (base && base.version === doc.version) {
      await this.db.bases.update(doc.key, { updatedAt: doc.updatedAt, updatedBy: doc.updatedBy })
      return true
    }
    if (base && base.version > doc.version) return true
    const apply = () =>
      this.db.transaction('rw', this.db.tables, async () => {
        const dirty = await this.db.outbox.get(doc.key)
        const mine = dirty ? await this.read(doc.key) : null
        const before = await this.db.bases.get(doc.key)
        const merged = mine === null ? (doc.deleted ? null : doc.data) : doc.deleted ? mine : combine(doc.key, before?.data ?? null, mine, doc.data)
        await this.write(doc.key, merged)
        await this.db.bases.put({ ...doc })
        // Nothing left to upload if the server already has the combined result.
        if (dirty && !doc.deleted && same(plain(merged), doc.data)) await this.db.outbox.delete(doc.key)
      })
    const practiceId = idOf(doc.key)
    if (practiceId === null) await apply()
    else if (!(await this.whenIdle(practiceId, async () => void (await apply())))) {
      result.waiting += 1
      return false
    }
    result.changed = true
    return true
  }

  private async push(key: string, result: SyncResult): Promise<void> {
    // More than one try only when another device keeps saving first.
    for (let attempt = 0; attempt < 4; attempt++) {
      const entry = await this.db.outbox.get(key)
      if (!entry) return
      const [data, base] = await Promise.all([this.read(key), this.db.bases.get(key)])
      const deleted = data === null
      // Discarded before it was ever uploaded, or changed and changed back.
      const settled = deleted ? !base || base.deleted : base !== undefined && !base.deleted && same(data, base.data)
      if (settled) return this.settle(key, entry.token)
      const version = base?.version ?? 0
      if (await this.store.put(key, version, deleted, data)) {
        const next: BaseEntry = {
          key, version: version + 1, deleted, data,
          // The real server time arrives with the next pull. The old one keeps that pull from skipping it.
          updatedAt: base?.updatedAt ?? '', updatedBy: '',
        }
        await this.settle(key, entry.token, next)
        return
      }
      const latest = await this.store.get(key)
      // Keep the old time. Moving it forward here could skip another document saved in between.
      if (!latest || !(await this.receive({ ...latest, updatedAt: base?.updatedAt ?? '' }, result))) return
    }
  }

  private settle(key: string, token: string, base?: BaseEntry): Promise<void> {
    return this.db.transaction('rw', this.db.outbox, this.db.bases, async () => {
      if (base) await this.db.bases.put(base)
      if ((await this.db.outbox.get(key))?.token === token) await this.db.outbox.delete(key)
    })
  }

  /** The device's copy, or null for a practice that is not here. */
  private async read(key: string): Promise<PracticeData | RosterData | HistoryData | LineupData | ScoutingData | SetNamesData | null> {
    const db = this.db
    if (isScoutingKey(key)) {
      const report = await db.scoutingReports.get(key)
      return report ? plain(packReport(report)) : null
    }
    return db.transaction('r', db.tables, async () => {
      if (key === 'roster') return plain({ team: (await db.teams.toArray())[0]!, players: await db.players.toArray() })
      if (key === 'history') {
        return plain({
          batches: await db.importBatches.toArray(), reps: await db.historicalReps.toArray(), counts: await db.historicalCounts.toArray(),
          stats: await db.historicalStats.toArray(),
        })
      }
      if (key === LINEUPS_KEY) return plain({ lineups: await db.lineups.toArray(), availability: await db.availability.toArray() })
      if (key === SET_NAMES_KEY) return plain({ names: await db.setNames.toArray() })
      const practice = await db.practices.get(idOf(key)!)
      if (!practice) return null
      const drills = await db.drills.where('practiceId').equals(practice.id).toArray()
      const ids = drills.map((d) => d.id)
      return plain({
        practice, drills,
        receptions: await db.receptions.where('drillId').anyOf(ids).toArray(),
        changes: await db.changes.where('drillId').anyOf(ids).toArray(),
      })
    })
  }

  private async write(key: string, value: unknown): Promise<void> {
    const db = this.db
    if (key === 'roster') {
      const { team, players } = value as RosterData
      check({ teams: [team], players })
      await db.teams.put(team)
      await db.players.clear()
      await db.players.bulkAdd(players)
      return
    }
    if (key === 'history') {
      const { batches, reps, counts, stats = [] } = value as HistoryData
      check({ importBatches: batches, historicalReps: reps, historicalCounts: counts, historicalStats: stats }, false)
      await Promise.all([db.importBatches.clear(), db.historicalReps.clear(), db.historicalCounts.clear(), db.historicalStats.clear()])
      await db.importBatches.bulkAdd(batches)
      await db.historicalReps.bulkAdd(reps)
      await db.historicalCounts.bulkAdd(counts)
      await db.historicalStats.bulkAdd(stats)
      return
    }
    if (key === LINEUPS_KEY) {
      const { lineups, availability } = value as LineupData
      check({ lineups, availability })
      await Promise.all([db.lineups.clear(), db.availability.clear()])
      await db.lineups.bulkAdd(lineups)
      await db.availability.bulkAdd(availability)
      return
    }
    if (key === SET_NAMES_KEY) {
      const { names } = value as SetNamesData
      if (!Array.isArray(names) || !names.every(isSetName)) throw new Error('The set names from the team are damaged.')
      await db.setNames.clear()
      await db.setNames.bulkAdd(names)
      return
    }
    if (isScoutingKey(key)) {
      if (value === null) return db.scoutingReports.delete(key)
      const report = unpackReport(value as ScoutingData)
      if (report.id !== key) throw new Error('The server sent a scouting report under the wrong name.')
      await db.scoutingReports.put(report)
      return
    }
    const id = idOf(key)!
    const old = await db.drills.where('practiceId').equals(id).primaryKeys()
    await db.changes.where('drillId').anyOf(old).delete()
    await db.receptions.where('drillId').anyOf(old).delete()
    await db.drills.bulkDelete(old)
    await db.practices.delete(id)
    if (value === null) return
    const { practice, drills, receptions, changes } = value as PracticeData
    if (practiceKey(practice.id) !== key) throw new Error('The server sent a practice under the wrong name.')
    check({ teams: [{ id: practice.teamId, name: '', timeZone: '' }], practices: [practice], drills, receptions, changes })
    await db.practices.add(practice)
    await db.drills.bulkAdd(drills)
    await db.receptions.bulkAdd(receptions)
    await db.changes.bulkAdd(changes)
  }
}

function combine(key: string, base: unknown, mine: unknown, theirs: unknown): unknown {
  if (key === 'roster') return mergeRoster(base as RosterData | null, mine as RosterData, theirs as RosterData)
  if (key === 'history') return mergeHistory(base as HistoryData | null, mine as HistoryData, theirs as HistoryData)
  if (key === LINEUPS_KEY) return mergeLineups(base as LineupData | null, mine as LineupData, theirs as LineupData)
  if (key === SET_NAMES_KEY) return mergeSetNames(base as SetNamesData | null, mine as SetNamesData, theirs as SetNamesData)
  if (isScoutingKey(key)) return mergeScouting(base as ScoutingData | null, mine as ScoutingData, theirs as ScoutingData)
  return mergePractice(base as PracticeData | null, mine as PracticeData, theirs as PracticeData)
}

/** The same checks as a backup file, so nothing malformed reaches the reports. */
function check(part: Partial<BackupData>, withPlayers = true): void {
  const data = { ...EMPTY, ...part }
  if (!withPlayers) {
    // Players live in another document, which may arrive later. Check everything else.
    const team = { id: 't', name: '', timeZone: '' }
    const ids = new Set([...data.historicalReps, ...data.historicalCounts, ...data.historicalStats].map((r) => r.playerId))
    data.teams = [team]
    data.players = [...ids].map((id) => ({ id, teamId: 't', displayName: '', jersey: '', active: true, createdAt: '2026-01-01T00:00:00Z' }))
  }
  parseBackup(serializeBackup(data))
}
