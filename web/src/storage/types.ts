import type { Grade, ServeType } from '../scoring/scoring'

export interface Team {
  id: string
  name: string
  timeZone: string
}

export interface Player {
  id: string
  teamId: string
  displayName: string
  jersey: string
  active: boolean
  createdAt: string
}

export interface Practice {
  id: string
  teamId: string
  localDate: string // YYYY-MM-DD in the team's time zone
  status: 'draft' | 'finished'
  startedAt: string
  finishedAt: string | null
}

/** Labels are copied here so renaming a player never changes an old drill. */
export interface LineupEntry {
  playerId: string
  label: string
  jersey: string
  active: boolean
}

export interface Drill {
  id: string
  practiceId: string
  type: 'serve-receive'
  name: string
  lineup: LineupEntry[]
  selectedServeType: ServeType
  status: 'active' | 'finished'
}

export interface Reception {
  id: string
  drillId: string
  playerId: string
  serveType: ServeType
  grade: Grade
  sequence: number
  capturedAt: string
  revision: number
  voidedAt: string | null
}

/** `id` is the operation ID, which is what makes a retry safe. */
export interface Change {
  id: string
  receptionId: string
  drillId: string
  action: 'create' | 'void'
  before: Reception | null
  after: Reception
  changedAt: string
}

export type Operation =
  | { kind: 'create'; operationId: string; at: string; reception: Reception }
  | {
      kind: 'void'
      operationId: string
      at: string
      receptionId: string
      expectedRevision: number
    }
  | { kind: 'set-serve'; operationId: string; at: string; drillId: string; serveType: ServeType }

export interface PracticeBundle {
  practice: Practice
  drills: Drill[]
  /** Ordered by drill, then sequence. Includes voided reps. */
  receptions: Reception[]
}

export interface PracticeListItem {
  practice: Practice
  drillNames: string[]
  activeReps: number
}

export interface NewPractice {
  localDate: string
  drillName: string
  playerIds: string[]
  serveType: ServeType
}

/** The screens depend on this contract only, so a synced version can replace it later. */
export interface PracticeRepository {
  initialize(): Promise<Team>
  listPlayers(): Promise<Player[]>
  addPlayer(input: { displayName: string; jersey: string }): Promise<Player>
  updatePlayer(
    id: string,
    patch: Partial<Pick<Player, 'displayName' | 'jersey' | 'active'>>,
  ): Promise<void>
  listPractices(): Promise<PracticeListItem[]>
  createPractice(input: NewPractice): Promise<PracticeBundle>
  getPractice(id: string): Promise<PracticeBundle | null>
  apply(operation: Operation): Promise<'applied' | 'duplicate'>
  finishPractice(id: string): Promise<void>
}

export class ValidationError extends Error {
  override name = 'ValidationError'
}
export class StaleRevisionError extends Error {
  override name = 'StaleRevisionError'
}
