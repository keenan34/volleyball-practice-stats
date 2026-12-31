import Dexie, { type EntityTable } from 'dexie'
import { isGrade, isServeType } from '../scoring/scoring'
import { DETAIL_LENGTH, isDetail } from '../roster/details'
import { isPhoto } from '../roster/photo'
import { NOTE_LENGTH, scoutingId } from '../scouting/sharing'
import { SET_NAME_LENGTH, SET_NAMES_KEY, type SetName } from '../scouting/setNames'
import { refreshNotes } from '../scouting/insights'
import { hasStaffReps, isStaffReceiveList } from '../scouting/staffReceive'
import type { OpponentRoster, ScoutingReport, StaffReceiveEntry } from '../scouting/types'
import { isLineup } from './lineupRules'
import { repKey } from './repKey'
import { settingsProblem } from './settings'
import {
  StaleRevisionError,
  ValidationError,
  type Availability,
  type AvailabilityStatus,
  type BackupData,
  type Change,
  type Drill,
  type HistoricalCount,
  type HistoricalRep,
  type HistoricalStat,
  type History,
  type HistoryInput,
  type ImportBatch,
  type NewDrill,
  type NewPractice,
  type Operation,
  type Player,
  type PlayerPatch,
  type Practice,
  type PracticeBundle,
  type PracticeListItem,
  type PracticeRepository,
  type Reception,
  type ReportSettings,
  type RestoreResult,
  type SavedLineup,
  type Team,
} from './types'

const TEAM: Team = { id: 'local-team', name: 'My team', timeZone: 'America/Chicago' }
const DEMO_JERSEYS = ['08', '12', '21']
export const isDemo = (p: Player) => DEMO_JERSEYS.includes(p.jersey) && p.displayName === `Passer ${p.jersey}`

/** A document to upload. The token changes with every edit, so an edit made mid-upload is never missed. */
export interface OutboxEntry {
  key: string
  token: string
}

/** What the server last held. `data` is the common ancestor when two devices changed the same thing. */
export interface BaseEntry {
  key: string
  version: number
  updatedAt: string
  updatedBy: string
  deleted: boolean
  data: unknown
}

/** Saved lineups and who can play, in one shared document. */
export const LINEUPS_KEY = 'lineups'
export const practiceKey = (practiceId: string): string => `practice-${practiceId}`

export class PracticeDatabase extends Dexie {
  teams!: EntityTable<Team, 'id'>
  players!: EntityTable<Player, 'id'>
  practices!: EntityTable<Practice, 'id'>
  drills!: EntityTable<Drill, 'id'>
  receptions!: EntityTable<Reception, 'id'>
  changes!: EntityTable<Change, 'id'>
  importBatches!: EntityTable<ImportBatch, 'id'>
  historicalReps!: EntityTable<HistoricalRep, 'id'>
  historicalCounts!: EntityTable<HistoricalCount, 'id'>
  historicalStats!: EntityTable<HistoricalStat, 'id'>
  lineups!: EntityTable<SavedLineup, 'id'>
  availability!: EntityTable<Availability, 'id'>
  scoutingReports!: EntityTable<ScoutingReport, 'id'>
  setNames!: EntityTable<SetName, 'id'>
  outbox!: EntityTable<OutboxEntry, 'key'>
  bases!: EntityTable<BaseEntry, 'key'>

  constructor(name: string, team = false) {
    super(name)
    // Never edit a released version. Add a new one with an upgrade and a test.
    this.version(1).stores({
      teams: 'id',
      players: 'id, teamId',
      practices: 'id, teamId, status, localDate',
      drills: 'id, practiceId',
      receptions: 'id, drillId, &[drillId+sequence]',
      changes: 'id, receptionId, drillId',
    })
    // Adds Excel history. Existing tables are unchanged.
    this.version(2).stores({ importBatches: 'id', historicalReps: 'id', historicalCounts: 'id' })
    // Adds team sync. Unused while the app is not signed in.
    this.version(3).stores({ outbox: 'key', bases: 'key' })
    // Adds attacking, serving and short court totals. An older version of the app may already have
    // downloaded them without knowing what they were, so they are recovered from its server copy.
    this.version(4).stores({ historicalStats: 'id' }).upgrade(async (tx) => {
      const base = (await tx.table('bases').get('history')) as { data?: { stats?: HistoricalStat[] } } | undefined
      if (base?.data?.stats) await tx.table('historicalStats').bulkAdd(base.data.stats)
    })
    // Adds saved lineups and who can play.
    this.version(5).stores({ lineups: 'id', availability: 'id' })
    // Adds opponent scouting reports imported from VolleyMetrics PDFs.
    this.version(6).stores({ scoutingReports: 'id, updatedAt' })
    // Reports are now shared. Ones already here are renamed after the college, not its initials, and queued for upload.
    this.version(7).stores({}).upgrade(async (tx) => {
      const table = tx.table('scoutingReports')
      const old = (await table.toArray()) as ScoutingReport[]
      await table.clear()
      for (const report of old.sort((a, b) => a.updatedAt.localeCompare(b.updatedAt))) {
        const id = scoutingId(report.teamName)
        await table.put({ ...report, id })
        if (team) await tx.table('outbox').put({ key: id, token: crypto.randomUUID() })
      }
    })
    // Adds our own names for set calls.
    this.version(8).stores({ setNames: 'id' })
  }
}

export class DexiePracticeRepository implements PracticeRepository {
  readonly db: PracticeDatabase

  /** With `team`, every change is also queued for upload, in the same transaction. */
  constructor(name = 'volleyball-practice-stats', readonly team = false) {
    this.db = new PracticeDatabase(name, team)
  }

  private async touch(key: string): Promise<void> {
    if (this.team) await this.db.outbox.put({ key, token: crypto.randomUUID() })
  }

  async initialize(): Promise<Team> {
    return this.db.transaction('rw', this.db.teams, this.db.players, async () => {
      const existing = await this.db.teams.get(TEAM.id)
      if (existing) return existing
      await this.db.teams.add(TEAM)
      // The team's roster comes from the server, so there are no demo passers.
      if (this.team) return TEAM
      const now = Date.now()
      await this.db.players.bulkAdd(
        DEMO_JERSEYS.map((jersey, i) => ({
          id: crypto.randomUUID(),
          teamId: TEAM.id,
          displayName: `Passer ${jersey}`,
          jersey,
          active: true,
          createdAt: new Date(now + i).toISOString(),
        })),
      )
      return TEAM
    })
  }

  async listPlayers(): Promise<Player[]> {
    const players = await this.db.players.where('teamId').equals(TEAM.id).toArray()
    return players.sort((a, b) => a.createdAt.localeCompare(b.createdAt))
  }

  async addPlayer(input: { displayName: string; jersey: string }): Promise<Player> {
    const displayName = input.displayName.trim()
    if (!displayName) throw new ValidationError('Enter a player name.')
    const player: Player = {
      id: crypto.randomUUID(),
      teamId: TEAM.id,
      displayName,
      jersey: input.jersey.trim(),
      active: true,
      createdAt: new Date().toISOString(),
    }
    await this.db.transaction('rw', this.db.players, this.db.outbox, async () => {
      await this.db.players.add(player)
      await this.touch('roster')
    })
    return player
  }

  async updatePlayer(
    id: string,
    patch: PlayerPatch,
  ): Promise<void> {
    const next = { ...patch }
    if (next.photo !== undefined && !isPhoto(next.photo)) throw new ValidationError('That photo cannot be used.')
    for (const key of ['position', 'height', 'year'] as const) {
      if (next[key] === undefined) continue
      next[key] = next[key].trim()
      if (!isDetail(next[key])) throw new ValidationError(`Keep position, height and class to ${DETAIL_LENGTH} characters.`)
    }
    if (next.displayName !== undefined) {
      next.displayName = next.displayName.trim()
      if (!next.displayName) throw new ValidationError('Enter a player name.')
    }
    await this.db.transaction('rw', this.db.players, this.db.outbox, async () => {
      if ((await this.db.players.update(id, next)) === 0 && !(await this.db.players.get(id))) {
        throw new ValidationError('That player no longer exists.')
      }
      await this.touch('roster')
    })
  }

  async listPractices(): Promise<PracticeListItem[]> {
    const { practices, drills, receptions } = this.db
    return this.db.transaction('r', practices, drills, receptions, async () => {
      const all = await practices.toArray()
      all.sort(
        (a, b) => b.localDate.localeCompare(a.localDate) || b.startedAt.localeCompare(a.startedAt),
      )
      return Promise.all(
        all.map(async (practice) => {
          const own = await this.drillsOf(practice.id)
          const reps = await receptions
            .where('drillId')
            .anyOf(own.map((d) => d.id))
            .toArray()
          return {
            practice,
            drillNames: own.map((d) => d.name),
            activeReps: reps.filter((r) => r.voidedAt === null).length,
          }
        }),
      )
    })
  }

  async createPractice(input: NewPractice): Promise<PracticeBundle> {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(input.localDate)) throw new ValidationError('Choose a date.')
    const { players, practices, drills } = this.db
    return this.db.transaction('rw', players, practices, drills, this.db.outbox, async () => {
      const practice: Practice = {
        id: crypto.randomUUID(),
        teamId: TEAM.id,
        localDate: input.localDate,
        status: 'draft',
        startedAt: new Date().toISOString(),
        finishedAt: null,
      }
      await practices.add(practice)
      const drill = await this.insertDrill(practice.id, input, 0)
      await this.touch(practiceKey(practice.id))
      return { practice, drills: [drill], receptions: [] }
    })
  }

  async addDrill(practiceId: string, input: NewDrill): Promise<Drill> {
    const { players, practices, drills } = this.db
    return this.db.transaction('rw', players, practices, drills, this.db.outbox, async () => {
      if ((await practices.get(practiceId))?.status !== 'draft') {
        throw new ValidationError('Reopen this practice before adding a drill.')
      }
      const own = await drills.where('practiceId').equals(practiceId).toArray()
      const position = Math.max(-1, ...own.map((d) => d.position ?? 0)) + 1
      await this.touch(practiceKey(practiceId))
      return this.insertDrill(practiceId, input, position)
    })
  }

  async getPractice(id: string): Promise<PracticeBundle | null> {
    const { practices, drills, receptions } = this.db
    return this.db.transaction('r', practices, drills, receptions, async () => {
      const practice = await practices.get(id)
      if (!practice) return null
      const own = await this.drillsOf(id)
      const reps: Reception[] = []
      for (const drill of own) {
        reps.push(...(await receptions.where('drillId').equals(drill.id).sortBy('sequence')))
      }
      return { practice, drills: own, receptions: reps }
    })
  }

  async listBundles(): Promise<PracticeBundle[]> {
    const { practices, drills, receptions } = this.db
    return this.db.transaction('r', practices, drills, receptions, async () => {
      const all = await practices.toArray()
      all.sort(
        (a, b) => a.localDate.localeCompare(b.localDate) || a.startedAt.localeCompare(b.startedAt),
      )
      const bundles: PracticeBundle[] = []
      for (const { id } of all) bundles.push((await this.getPractice(id))!)
      return bundles
    })
  }

  async saveSettings(settings: ReportSettings): Promise<void> {
    const problem = settingsProblem(settings)
    if (problem) throw new ValidationError(problem)
    await this.db.transaction('rw', this.db.teams, this.db.outbox, async () => {
      await this.db.teams.update(TEAM.id, { settings })
      await this.touch('roster')
    })
  }

  async addPlayers(input: { displayName: string; jersey: string }[], retireDemo: boolean): Promise<number> {
    const { players } = this.db
    return this.db.transaction('rw', players, this.db.outbox, async () => {
      await this.touch('roster')
      const existing = await players.toArray()
      const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase()
      const now = Date.now()
      const fresh = input.filter((i) => !existing.some((p) => same(p.displayName, i.displayName)))
      if (fresh.some((i) => !i.displayName.trim())) throw new ValidationError('Every player needs a name.')
      await players.bulkAdd(
        fresh.map((i, n) => ({
          id: crypto.randomUUID(),
          teamId: TEAM.id,
          displayName: i.displayName.trim(),
          jersey: i.jersey.trim(),
          active: true,
          createdAt: new Date(now + n).toISOString(),
        })),
      )
      if (retireDemo) {
        for (const p of existing.filter(isDemo)) await players.update(p.id, { active: false })
      }
      return fresh.length
    })
  }

  async getHistory(): Promise<History | null> {
    const { importBatches, historicalReps, historicalCounts, historicalStats } = this.db
    return this.db.transaction('r', importBatches, historicalReps, historicalCounts, historicalStats, async () => {
      const [batch] = await importBatches.toArray()
      if (!batch) return null
      const reps = await historicalReps.toArray()
      return { batch, reps: reps.sort((a, b) => a.order - b.order), counts: await historicalCounts.toArray(), stats: await historicalStats.toArray() }
    })
  }

  async saveHistory({ fileName, reps, counts, stats }: HistoryInput): Promise<void> {
    const { players, importBatches, historicalReps, historicalCounts, historicalStats } = this.db
    await this.db.transaction('rw', [players, importBatches, historicalReps, historicalCounts, historicalStats, this.db.outbox], async () => {
      await this.touch('history')
      const known = new Set(await players.toCollection().primaryKeys())
      if ([...reps, ...counts].some((r) => !isServeType(r.serveType)) || [...reps, ...counts, ...stats].some((r) => !known.has(r.playerId))) {
        throw new ValidationError('The import names a player who is not on the roster.')
      }
      if (reps.some((r) => !isGrade(r.grade))) throw new ValidationError('Grade must be 0, 1, 2 or 3.')
      if ([...reps, ...counts, ...stats].some((r) => r.localDate !== undefined && r.localDate !== null && !/^\d{4}-\d{2}-\d{2}$/.test(r.localDate))) {
        throw new ValidationError('The import has an invalid date.')
      }
      if (counts.some((c) => [c.n0, c.n1, c.n2, c.n3].some((n) => !Number.isInteger(n) || n < 0))) {
        throw new ValidationError('The import has an invalid count.')
      }
      const removed = (await importBatches.toArray())[0]?.removed
      await Promise.all([importBatches.clear(), historicalReps.clear(), historicalCounts.clear(), historicalStats.clear()])
      const batchId = crypto.randomUUID()
      await importBatches.add({ id: batchId, fileName, importedAt: new Date().toISOString(), ...(removed && { removed }) })
      await historicalReps.bulkAdd(reps.map((r) => ({ ...r, id: crypto.randomUUID(), batchId })))
      await historicalCounts.bulkAdd(counts.map((c) => ({ ...c, id: crypto.randomUUID(), batchId })))
      await historicalStats.bulkAdd(stats.map((s) => ({ ...s, id: crypto.randomUUID(), batchId })))
    })
  }

  async removeHistory(): Promise<void> {
    const { importBatches, historicalReps, historicalCounts, historicalStats } = this.db
    await this.db.transaction('rw', [importBatches, historicalReps, historicalCounts, historicalStats, this.db.outbox], async () => {
      await this.touch('history')
      await Promise.all([importBatches.clear(), historicalReps.clear(), historicalCounts.clear(), historicalStats.clear()])
    })
  }

  async removeHistoryDay(localDate: string | null): Promise<void> {
    const { importBatches, historicalReps, historicalCounts, historicalStats } = this.db
    await this.db.transaction('rw', [importBatches, historicalReps, historicalCounts, historicalStats, this.db.outbox], async () => {
      const [batch] = await importBatches.toArray()
      const onDay = (r: { localDate?: string | null }) => (r.localDate ?? null) === localDate
      const [reps, counts, stats] = [
        await historicalReps.filter(onDay).toArray(), await historicalCounts.filter(onDay).toArray(), await historicalStats.filter(onDay).toArray(),
      ]
      if (!batch || reps.length + counts.length + stats.length === 0) throw new ValidationError('That practice was already deleted.')
      const before = batch.removed ?? { reps: [], counts: [], stats: [] }
      await importBatches.put({
        ...batch,
        removed: {
          reps: [...before.reps, ...reps.map(repKey)],
          counts: [...before.counts, ...counts.map(({ id: _, batchId: __, ...c }) => c)],
          stats: [...before.stats, ...stats.map(({ id: _, batchId: __, ...s }) => s)],
        },
      })
      await historicalReps.bulkDelete(reps.map((r) => r.id))
      await historicalCounts.bulkDelete(counts.map((c) => c.id))
      await historicalStats.bulkDelete(stats.map((s) => s.id))
      await this.touch('history')
    })
  }

  /** The rep and its history entry are written together or not at all. */
  async apply(op: Operation): Promise<'applied' | 'duplicate'> {
    const { practices, drills, receptions, changes, players } = this.db
    return this.db.transaction('rw', [practices, drills, receptions, changes, players, this.db.outbox], async () => {
      if (op.kind === 'set-lineup') {
        const drill = await this.openDrill(op.drillId)
        const ids = op.lineup.map((e) => e.playerId)
        if (new Set(ids).size !== ids.length) throw new ValidationError('A passer is listed twice.')
        if (!op.lineup.some((e) => e.active)) throw new ValidationError('Choose at least one passer.')
        if (drill.lineup.some((e) => !ids.includes(e.playerId))) throw new ValidationError('A passer already in this drill is missing.')
        const old = new Map(drill.lineup.map((e) => [e.playerId, e]))
        const found = await players.bulkGet(ids)
        const lineup = op.lineup.map(({ playerId, active }, i) => {
          const [was, p] = [old.get(playerId), found[i]]
          if (was) return { ...was, active }
          if (!p) throw new ValidationError('A chosen player no longer exists.')
          return { playerId, label: p.displayName, jersey: p.jersey, active }
        })
        await drills.update(op.drillId, { lineup })
        return 'applied'
      }
      if (op.kind === 'set-serve') {
        if (!isServeType(op.serveType)) throw new ValidationError('Unknown serve type.')
        await this.openDrill(op.drillId)
        await drills.update(op.drillId, { selectedServeType: op.serveType })
        return 'applied'
      }
      if (await changes.get(op.operationId)) return 'duplicate'

      if (op.kind === 'create') {
        const rep = op.reception
        if (!isGrade(rep.grade)) throw new ValidationError('Grade must be 0, 1, 2 or 3.')
        if (!isServeType(rep.serveType)) throw new ValidationError('Unknown serve type.')
        if (!Number.isInteger(rep.sequence) || rep.sequence < 1 || rep.revision !== 1) {
          throw new ValidationError('Invalid sequence or revision.')
        }
        const drill = await this.openDrill(rep.drillId)
        if (!drill.lineup.some((e) => e.active && e.playerId === rep.playerId)) {
          throw new ValidationError('That player is not in this drill.')
        }
        await receptions.add(rep)
        await changes.add({
          id: op.operationId,
          receptionId: rep.id,
          drillId: rep.drillId,
          action: 'create',
          before: null,
          after: rep,
          changedAt: op.at,
        })
        return 'applied'
      }

      const targets = op.kind === 'correct' ? op.targets : [op]
      if (targets.length === 0) throw new ValidationError('No reps were chosen.')
      for (const [index, target] of targets.entries()) {
        const before = await receptions.get(target.receptionId)
        if (!before) throw new ValidationError('That rep does not exist.')
        const drill = await this.openDrill(before.drillId)
        if (
          before.revision !== target.expectedRevision ||
          (before.voidedAt !== null) !== (op.kind === 'restore')
        ) {
          throw new StaleRevisionError('This rep changed since it was loaded.')
        }
        const after: Reception = { ...before, revision: before.revision + 1 }
        if (op.kind !== 'correct') after.voidedAt = op.kind === 'void' ? op.at : null
        else {
          const { playerId, serveType, grade } = { ...before, ...op.patch }
          if (!isGrade(grade)) throw new ValidationError('Grade must be 0, 1, 2 or 3.')
          if (!isServeType(serveType)) throw new ValidationError('Unknown serve type.')
          if (!drill.lineup.some((e) => e.playerId === playerId)) {
            throw new ValidationError('That player is not in this drill.')
          }
          Object.assign(after, { playerId, serveType, grade })
        }
        await receptions.put(after)
        await changes.add({
          // The first entry carries the operation ID, which is what a retry looks for.
          id: index === 0 ? op.operationId : `${op.operationId}:${index}`,
          receptionId: before.id,
          drillId: before.drillId,
          action: op.kind,
          before,
          after,
          changedAt: op.at,
          ...(targets.length > 1 && { groupId: op.operationId }),
        })
      }
      return 'applied'
    })
  }

  async history(receptionId: string): Promise<Change[]> {
    const own = await this.db.changes.where('receptionId').equals(receptionId).toArray()
    return own.sort((a, b) => a.after.revision - b.after.revision)
  }

  async finishPractice(id: string): Promise<void> {
    const { practices, drills } = this.db
    await this.db.transaction('rw', practices, drills, this.db.outbox, async () => {
      const practice = await practices.get(id)
      if (!practice) throw new ValidationError('That practice does not exist.')
      if (practice.status === 'finished') return
      await this.touch(practiceKey(id))
      await drills.where('practiceId').equals(id).modify({ status: 'finished' })
      await practices.update(id, { status: 'finished', finishedAt: new Date().toISOString() })
    })
  }

  async reopenPractice(id: string): Promise<void> {
    const { practices, drills } = this.db
    await this.db.transaction('rw', practices, drills, this.db.outbox, async () => {
      if (!(await practices.get(id))) throw new ValidationError('That practice does not exist.')
      await this.touch(practiceKey(id))
      await drills.where('practiceId').equals(id).modify({ status: 'active' })
      await practices.update(id, { status: 'draft', finishedAt: null })
    })
  }

  discardPractice(id: string): Promise<void> {
    return this.removePractice(id, 'draft')
  }

  deletePractice(id: string): Promise<void> {
    return this.removePractice(id, 'finished')
  }

  /** Refuses if the practice was finished or reopened since the button was shown. */
  private async removePractice(id: string, status: Practice['status']): Promise<void> {
    const { practices, drills, receptions, changes } = this.db
    await this.db.transaction('rw', [practices, drills, receptions, changes, this.db.outbox], async () => {
      const practice = await practices.get(id)
      if (!practice) return
      if (practice.status !== status) {
        throw new ValidationError(status === 'draft' ? 'A finished practice cannot be discarded.' : 'This practice was reopened. Reload the page and try again.')
      }
      const ids = (await this.drillsOf(id)).map((d) => d.id)
      await changes.where('drillId').anyOf(ids).delete()
      await receptions.where('drillId').anyOf(ids).delete()
      await drills.bulkDelete(ids)
      await practices.delete(id)
      await this.touch(practiceKey(id))
    })
  }

  async listLineups(): Promise<SavedLineup[]> {
    return (await this.db.lineups.toArray()).sort((a, b) => a.name.localeCompare(b.name))
  }

  async saveLineup(input: Omit<SavedLineup, 'updatedAt'>): Promise<SavedLineup> {
    const lineup: SavedLineup = { ...input, name: input.name.trim(), updatedAt: new Date().toISOString() }
    if (!lineup.name) throw new ValidationError('Name this lineup.')
    if (!isLineup(lineup)) throw new ValidationError('That lineup cannot be saved.')
    await this.db.transaction('rw', this.db.lineups, this.db.outbox, async () => {
      await this.db.lineups.put(lineup)
      await this.touch(LINEUPS_KEY)
    })
    return lineup
  }

  async deleteLineup(id: string): Promise<void> {
    await this.db.transaction('rw', this.db.lineups, this.db.outbox, async () => {
      await this.db.lineups.delete(id)
      await this.touch(LINEUPS_KEY)
    })
  }

  listAvailability(): Promise<Availability[]> {
    return this.db.availability.toArray()
  }

  async setAvailability(playerId: string, status: AvailabilityStatus | null): Promise<void> {
    const { availability, players } = this.db
    await this.db.transaction('rw', availability, players, this.db.outbox, async () => {
      if (!(await players.get(playerId))) throw new ValidationError('That player no longer exists.')
      if (status === null) await availability.delete(playerId)
      else await availability.put({ id: playerId, status, since: new Date().toISOString() })
      await this.touch(LINEUPS_KEY)
    })
  }

  async listScoutingReports(): Promise<ScoutingReport[]> {
    const rows = await this.db.scoutingReports.toArray()
    return rows.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
  }

  /** Importing a college again replaces its numbers and keeps the coach's notes, roster, and staff receive stats. */
  async saveScoutingReport(report: ScoutingReport): Promise<ScoutingReport> {
    return this.db.transaction('rw', this.db.scoutingReports, this.db.outbox, async () => {
      const before = await this.db.scoutingReports.get(report.id)
      const saved: ScoutingReport = { ...report, notes: before?.notes.length ? before.notes : report.notes, updatedAt: new Date().toISOString() }
      if (before?.roster) saved.roster = before.roster
      if (before?.staffReceive?.length) saved.staffReceive = before.staffReceive
      await this.db.scoutingReports.put(saved)
      await this.touch(report.id)
      return saved
    })
  }

  /** Changes the notes as they are now, so one that just arrived from another coach is not lost. */
  async changeScoutingNotes(id: string, change: (notes: readonly string[]) => readonly string[]): Promise<void> {
    await this.db.transaction('rw', this.db.scoutingReports, this.db.outbox, async () => {
      const existing = await this.db.scoutingReports.get(id)
      if (!existing) throw new ValidationError('That scouting report no longer exists.')
      const notes = [...new Set(change(existing.notes).map((n) => n.trim().slice(0, NOTE_LENGTH)).filter(Boolean))]
      await this.db.scoutingReports.put({ ...existing, notes, updatedAt: new Date().toISOString() })
      await this.touch(id)
    })
  }

  /** Adds the college's current roster. Automatic notes about players who left are replaced. */
  async saveOpponentRoster(id: string, roster: Omit<OpponentRoster, 'savedAt'>): Promise<void> {
    if (roster.players.length === 0) throw new ValidationError('No players were found.')
    await this.db.transaction('rw', this.db.scoutingReports, this.db.outbox, async () => {
      const existing = await this.db.scoutingReports.get(id)
      if (!existing) throw new ValidationError('That scouting report no longer exists.')
      const now = new Date().toISOString()
      const next: ScoutingReport = { ...existing, roster: { ...roster, savedAt: now }, updatedAt: now }
      await this.db.scoutingReports.put({ ...next, notes: refreshNotes(existing, next) })
      await this.touch(id)
    })
  }

  /** Saves staff-charted 0–3 opponent receive grades. Empty entries are removed. */
  async saveStaffReceive(id: string, entries: readonly StaffReceiveEntry[]): Promise<void> {
    const cleaned = entries
      .map((e) => ({ ...e, jersey: e.jersey.trim().slice(0, 6), name: e.name.trim().slice(0, 60) }))
      .filter((e) => e.name.length > 0 && hasStaffReps(e))
    if (!isStaffReceiveList(cleaned)) throw new ValidationError('Some receive counts could not be saved.')
    await this.db.transaction('rw', this.db.scoutingReports, this.db.outbox, async () => {
      const existing = await this.db.scoutingReports.get(id)
      if (!existing) throw new ValidationError('That scouting report no longer exists.')
      const next: ScoutingReport = { ...existing, updatedAt: new Date().toISOString() }
      if (cleaned.length > 0) next.staffReceive = cleaned
      else delete next.staffReceive
      await this.db.scoutingReports.put(next)
      await this.touch(id)
    })
  }

  async deleteScoutingReport(id: string): Promise<void> {
    await this.db.transaction('rw', this.db.scoutingReports, this.db.outbox, async () => {
      await this.db.scoutingReports.delete(id)
      await this.touch(id)
    })
  }

  listSetNames(): Promise<SetName[]> {
    return this.db.setNames.toArray()
  }

  /** An empty name goes back to the one VolleyMetrics uses. */
  async renameSets(changes: readonly { id: string; name: string }[]): Promise<void> {
    await this.db.transaction('rw', this.db.setNames, this.db.outbox, async () => {
      for (const { id, name: typed } of changes) {
        const name = typed.trim()
        if (name.length > SET_NAME_LENGTH) throw new ValidationError(`Keep set names to ${SET_NAME_LENGTH} characters.`)
        if (!name || name === id) await this.db.setNames.delete(id)
        else if ((await this.db.setNames.get(id))?.name !== name) await this.db.setNames.put({ id, name, updatedAt: new Date().toISOString() })
      }
      await this.touch(SET_NAMES_KEY)
    })
  }

  async exportData(): Promise<BackupData> {
    const { teams, players, practices, drills, receptions, changes } = this.db
    return this.db.transaction('r', this.db.tables, async () => ({
      teams: await teams.toArray(),
      players: await players.toArray(),
      practices: await practices.toArray(),
      drills: await drills.toArray(),
      receptions: await receptions.toArray(),
      changes: await changes.toArray(),
      importBatches: await this.db.importBatches.toArray(),
      historicalReps: await this.db.historicalReps.toArray(),
      historicalCounts: await this.db.historicalCounts.toArray(),
      historicalStats: await this.db.historicalStats.toArray(),
      lineups: await this.db.lineups.toArray(),
      availability: await this.db.availability.toArray(),
    }))
  }

  /** `data` must already be validated. Adds what is missing and never overwrites a practice. */
  async restoreData(data: BackupData): Promise<RestoreResult> {
    const { teams, players, practices, drills, receptions, changes } = this.db
    return this.db.transaction('rw', this.db.tables, async () => {
      const here = new Set(await practices.toCollection().primaryKeys())
      const roster = await players.toArray()
      const untouched =
        !this.team && here.size === 0 &&
        roster.every((p) => p.active && isDemo(p))
      // A new device holds only the demo passers, so the backup replaces them.
      if (untouched) {
        await players.clear()
        await teams.clear()
      }
      const missing = data.practices.filter((p) => !here.has(p.id))
      const practiceIds = new Set(missing.map((p) => p.id))
      const newDrills = data.drills.filter((d) => practiceIds.has(d.practiceId))
      const drillIds = new Set(newDrills.map((d) => d.id))
      const known = new Set([
        ...(await players.toCollection().primaryKeys()),
        ...(await teams.toCollection().primaryKeys()),
      ])
      await teams.bulkAdd(data.teams.filter((x) => !known.has(x.id)))
      await players.bulkAdd(data.players.filter((x) => !known.has(x.id)))
      await practices.bulkAdd(missing)
      await drills.bulkAdd(newDrills)
      await receptions.bulkAdd(data.receptions.filter((x) => drillIds.has(x.drillId)))
      await changes.bulkAdd(data.changes.filter((x) => drillIds.has(x.drillId)))
      // One Excel import at a time, and the one already here wins.
      if ((await this.db.importBatches.count()) === 0) {
        await this.db.importBatches.bulkAdd(data.importBatches)
        await this.db.historicalReps.bulkAdd(data.historicalReps)
        await this.db.historicalCounts.bulkAdd(data.historicalCounts)
        await this.db.historicalStats.bulkAdd(data.historicalStats)
      }
      for (const p of missing) await this.touch(practiceKey(p.id))
      const [savedLineups, statuses] = [await this.db.lineups.toCollection().primaryKeys(), await this.db.availability.toCollection().primaryKeys()]
      const newLineups = data.lineups.filter((l) => !savedLineups.includes(l.id))
      // On a team, who can play today comes from the team, never from an old backup.
      const newStatuses = this.team ? [] : data.availability.filter((a) => !statuses.includes(a.id))
      await this.db.lineups.bulkAdd(newLineups)
      await this.db.availability.bulkAdd(newStatuses)
      if (newLineups.length + newStatuses.length > 0) await this.touch(LINEUPS_KEY)
      if (data.players.some((x) => !known.has(x.id))) await this.touch('roster')
      if (data.importBatches.length > 0) await this.touch('history')
      return { added: missing.length, kept: data.practices.length - missing.length }
    })
  }

  private async drillsOf(practiceId: string): Promise<Drill[]> {
    const own = await this.db.drills.where('practiceId').equals(practiceId).toArray()
    return own.sort((a, b) => (a.position ?? 0) - (b.position ?? 0))
  }

  private async insertDrill(practiceId: string, input: NewDrill, position: number): Promise<Drill> {
    const name = input.drillName.trim()
    if (!name) throw new ValidationError('Enter a drill name.')
    if (!isServeType(input.serveType)) throw new ValidationError('Choose a serve type.')
    if (input.playerIds.length === 0) throw new ValidationError('Choose at least one passer.')
    if (new Set(input.playerIds).size !== input.playerIds.length) {
      throw new ValidationError('A passer is listed twice.')
    }
    const found = await this.db.players.bulkGet(input.playerIds)
    const drill: Drill = {
      id: crypto.randomUUID(),
      practiceId,
      type: 'serve-receive',
      name,
      lineup: found.map((p) => {
        if (!p) throw new ValidationError('A chosen player no longer exists.')
        return { playerId: p.id, label: p.displayName, jersey: p.jersey, active: true }
      }),
      selectedServeType: input.serveType,
      status: 'active',
      position,
    }
    await this.db.drills.add(drill)
    return drill
  }

  /** Called for every change to a drill, so this is also where the practice is queued for upload. */
  private async openDrill(drillId: string): Promise<Drill> {
    const drill = await this.db.drills.get(drillId)
    if (!drill) throw new ValidationError('That drill does not exist.')
    const practice = await this.db.practices.get(drill.practiceId)
    if (practice?.status !== 'draft' || drill.status !== 'active') {
      throw new ValidationError('This practice is finished.')
    }
    await this.touch(practiceKey(drill.practiceId))
    return drill
  }
}
