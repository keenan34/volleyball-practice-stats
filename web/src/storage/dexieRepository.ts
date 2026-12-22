import Dexie, { type EntityTable } from 'dexie'
import { isGrade, isServeType } from '../scoring/scoring'
import {
  StaleRevisionError,
  ValidationError,
  type Change,
  type Drill,
  type NewPractice,
  type Operation,
  type Player,
  type Practice,
  type PracticeBundle,
  type PracticeListItem,
  type PracticeRepository,
  type Reception,
  type Team,
} from './types'

const TEAM: Team = { id: 'local-team', name: 'My team', timeZone: 'America/Chicago' }
const DEMO_JERSEYS = ['08', '12', '21']

class PracticeDatabase extends Dexie {
  teams!: EntityTable<Team, 'id'>
  players!: EntityTable<Player, 'id'>
  practices!: EntityTable<Practice, 'id'>
  drills!: EntityTable<Drill, 'id'>
  receptions!: EntityTable<Reception, 'id'>
  changes!: EntityTable<Change, 'id'>

  constructor(name: string) {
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
  }
}

export class DexiePracticeRepository implements PracticeRepository {
  readonly db: PracticeDatabase

  constructor(name = 'volleyball-practice-stats') {
    this.db = new PracticeDatabase(name)
  }

  async initialize(): Promise<Team> {
    return this.db.transaction('rw', this.db.teams, this.db.players, async () => {
      const existing = await this.db.teams.get(TEAM.id)
      if (existing) return existing
      await this.db.teams.add(TEAM)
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
    await this.db.players.add(player)
    return player
  }

  async updatePlayer(
    id: string,
    patch: Partial<Pick<Player, 'displayName' | 'jersey' | 'active'>>,
  ): Promise<void> {
    const next = { ...patch }
    if (next.displayName !== undefined) {
      next.displayName = next.displayName.trim()
      if (!next.displayName) throw new ValidationError('Enter a player name.')
    }
    if ((await this.db.players.update(id, next)) === 0 && !(await this.db.players.get(id))) {
      throw new ValidationError('That player no longer exists.')
    }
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
          const own = await drills.where('practiceId').equals(practice.id).toArray()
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
    const name = input.drillName.trim()
    if (!name) throw new ValidationError('Enter a drill name.')
    if (!/^\d{4}-\d{2}-\d{2}$/.test(input.localDate)) throw new ValidationError('Choose a date.')
    if (!isServeType(input.serveType)) throw new ValidationError('Choose a serve type.')
    if (input.playerIds.length === 0) throw new ValidationError('Choose at least one passer.')
    if (new Set(input.playerIds).size !== input.playerIds.length) {
      throw new ValidationError('A passer is listed twice.')
    }
    const { players, practices, drills } = this.db
    return this.db.transaction('rw', players, practices, drills, async () => {
      const found = await players.bulkGet(input.playerIds)
      const practice: Practice = {
        id: crypto.randomUUID(),
        teamId: TEAM.id,
        localDate: input.localDate,
        status: 'draft',
        startedAt: new Date().toISOString(),
        finishedAt: null,
      }
      const drill: Drill = {
        id: crypto.randomUUID(),
        practiceId: practice.id,
        type: 'serve-receive',
        name,
        lineup: found.map((p) => {
          if (!p) throw new ValidationError('A chosen player no longer exists.')
          return { playerId: p.id, label: p.displayName, jersey: p.jersey, active: true }
        }),
        selectedServeType: input.serveType,
        status: 'active',
      }
      await practices.add(practice)
      await drills.add(drill)
      return { practice, drills: [drill], receptions: [] }
    })
  }

  async getPractice(id: string): Promise<PracticeBundle | null> {
    const { practices, drills, receptions } = this.db
    return this.db.transaction('r', practices, drills, receptions, async () => {
      const practice = await practices.get(id)
      if (!practice) return null
      const own = await drills.where('practiceId').equals(id).toArray()
      const reps: Reception[] = []
      for (const drill of own) {
        reps.push(...(await receptions.where('drillId').equals(drill.id).sortBy('sequence')))
      }
      return { practice, drills: own, receptions: reps }
    })
  }

  /** The rep and its history entry are written together or not at all. */
  async apply(op: Operation): Promise<'applied' | 'duplicate'> {
    const { practices, drills, receptions, changes } = this.db
    return this.db.transaction('rw', practices, drills, receptions, changes, async () => {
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

      const before = await receptions.get(op.receptionId)
      if (!before) throw new ValidationError('That rep does not exist.')
      await this.openDrill(before.drillId)
      if (before.revision !== op.expectedRevision || before.voidedAt !== null) {
        throw new StaleRevisionError('This rep changed since it was loaded.')
      }
      const after: Reception = { ...before, revision: before.revision + 1, voidedAt: op.at }
      await receptions.put(after)
      await changes.add({
        id: op.operationId,
        receptionId: before.id,
        drillId: before.drillId,
        action: 'void',
        before,
        after,
        changedAt: op.at,
      })
      return 'applied'
    })
  }

  async finishPractice(id: string): Promise<void> {
    const { practices, drills } = this.db
    await this.db.transaction('rw', practices, drills, async () => {
      const practice = await practices.get(id)
      if (!practice) throw new ValidationError('That practice does not exist.')
      if (practice.status === 'finished') return
      await drills.where('practiceId').equals(id).modify({ status: 'finished' })
      await practices.update(id, { status: 'finished', finishedAt: new Date().toISOString() })
    })
  }

  private async openDrill(drillId: string): Promise<Drill> {
    const drill = await this.db.drills.get(drillId)
    if (!drill) throw new ValidationError('That drill does not exist.')
    const practice = await this.db.practices.get(drill.practiceId)
    if (practice?.status !== 'draft' || drill.status !== 'active') {
      throw new ValidationError('This practice is finished.')
    }
    return drill
  }
}
