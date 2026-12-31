import type { Grade, GradeCounts, ServeType } from '../scoring/scoring'

/** An average above `strong` is strong, below `low` needs work, and anything else is in between. */
export interface Target {
  low: number
  strong: number
}

export interface ReportSettings {
  targets: Partial<Record<ServeType, Target>>
  /** Averages from fewer reps than this are marked as limited evidence. */
  minReps: number
}

export const DEFAULT_SETTINGS: ReportSettings = { targets: {}, minReps: 20 }

export interface Team {
  id: string
  name: string
  timeZone: string
  /** Entered on the device. Missing until the coach sets targets. */
  settings?: ReportSettings
}

export interface Player {
  id: string
  teamId: string
  displayName: string
  jersey: string
  active: boolean
  createdAt: string
  /** A small JPEG data URL. Missing without a photo. */
  photo?: string
  position?: string
  height?: string
  /** Class year, such as Fr. or Jr. */
  year?: string
}

export type PlayerPatch = Partial<Pick<Player, 'displayName' | 'jersey' | 'active' | 'photo' | 'position' | 'height' | 'year'>>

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
  /** Order within the practice. Missing on drills made before M1b, which were always first. */
  position?: number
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
  action: 'create' | 'correct' | 'void' | 'restore'
  before: Reception | null
  after: Reception
  changedAt: string
  /** Shared by every rep changed in one action. */
  groupId?: string
}

export type Correction = Partial<Pick<Reception, 'playerId' | 'serveType' | 'grade'>>

export type Operation =
  | { kind: 'create'; operationId: string; at: string; reception: Reception }
  | {
      kind: 'void' | 'restore'
      operationId: string
      at: string
      receptionId: string
      expectedRevision: number
    }
  | {
      kind: 'correct'
      operationId: string
      at: string
      /** Several reps share one correction when a forgotten serve switch is fixed. */
      targets: { receptionId: string; expectedRevision: number }[]
      patch: Correction
    }
  | { kind: 'set-serve'; operationId: string; at: string; drillId: string; serveType: ServeType }
  /** Passers who come out stay listed as inactive, so their reps always have an owner. */
  | { kind: 'set-lineup'; operationId: string; at: string; drillId: string; lineup: LineupEntry[] }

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

export interface NewDrill {
  drillName: string
  playerIds: string[]
  serveType: ServeType
}

export interface NewPractice extends NewDrill {
  localDate: string
}

/** One Excel import. Importing again replaces it, so nothing is ever counted twice. */
export interface ImportBatch {
  id: string
  fileName: string
  importedAt: string
  /** What was in practices someone deleted. The sheet still has it, so a later import must leave it out. */
  removed?: RemovedHistory
}

export interface RemovedHistory {
  /** Made by `repKey`. */
  reps: string[]
  counts: Omit<HistoricalCount, 'id' | 'batchId'>[]
  stats: StatInput[]
}

/** A single grade from the old sheet. It has no time, and maybe no date, so none is invented. */
export interface HistoricalRep {
  id: string
  batchId: string
  playerId: string
  serveType: ServeType
  grade: Grade
  localDate: string | null
  order: number
  sourceCell: string
}

/** Totals from the sheet that cannot be split into single reps. */
export interface HistoricalCount extends GradeCounts {
  id: string
  batchId: string
  playerId: string
  serveType: ServeType
  localDate?: string | null
  sourceCell: string
}

export type StatKind = 'attack' | 'serve' | 'short-court'
export type AttackContext = 'in' | 'medium' | 'out'

/** One player's totals from the sheet: kills, errors, attempts; aces, errors, serves; or wins, losses, games. */
export interface HistoricalStat {
  id: string
  batchId: string
  playerId: string
  kind: StatKind
  /** Only for attacks. */
  context: AttackContext | null
  good: number
  bad: number
  total: number
  localDate?: string | null
  sourceCell: string
}
export type StatInput = Omit<HistoricalStat, 'id' | 'batchId'>

export interface HistoryInput {
  stats: StatInput[]
  fileName: string
  reps: Omit<HistoricalRep, 'id' | 'batchId'>[]
  counts: Omit<HistoricalCount, 'id' | 'batchId'>[]
}

export interface History {
  stats: HistoricalStat[]
  batch: ImportBatch
  reps: HistoricalRep[]
  counts: HistoricalCount[]
}

export type LineupSystem = '5-1' | '6-2'
export const SPOT_IDS = ['S1', 'S2', 'OH1', 'OH2', 'MB1', 'MB2', 'O1', 'O2', 'L'] as const
export type Spot = (typeof SPOT_IDS)[number]
/** Player IDs. An empty spot is left out. */
export type Spots = Partial<Record<Spot, string>>
export interface SavedLineup {
  id: string
  name: string
  system: LineupSystem
  spots: Spots
  updatedAt: string
}

/** Only whether someone can play. The reason is never stored. Available players have no entry. */
export type AvailabilityStatus = 'out' | 'limited'
export interface Availability {
  /** The player's ID. */
  id: string
  status: AvailabilityStatus
  since: string
}

export interface BackupData {
  lineups: SavedLineup[]
  availability: Availability[]
  teams: Team[]
  players: Player[]
  practices: Practice[]
  drills: Drill[]
  receptions: Reception[]
  changes: Change[]
  importBatches: ImportBatch[]
  historicalReps: HistoricalRep[]
  historicalCounts: HistoricalCount[]
  historicalStats: HistoricalStat[]
}

export interface RestoreResult {
  added: number
  /** Practices already on this device. They are never overwritten. */
  kept: number
}

/** The screens depend on this contract only, so a synced version can replace it later. */
export interface PracticeRepository {
  initialize(): Promise<Team>
  listPlayers(): Promise<Player[]>
  addPlayer(input: { displayName: string; jersey: string }): Promise<Player>
  updatePlayer(
    id: string,
    patch: PlayerPatch,
  ): Promise<void>
  listPractices(): Promise<PracticeListItem[]>
  createPractice(input: NewPractice): Promise<PracticeBundle>
  getPractice(id: string): Promise<PracticeBundle | null>
  /** Every practice with its reps, oldest first. */
  listBundles(): Promise<PracticeBundle[]>
  saveSettings(settings: ReportSettings): Promise<void>
  getHistory(): Promise<History | null>
  /** Replaces any earlier Excel import. Practices recorded in the app are not touched. */
  saveHistory(input: HistoryInput): Promise<void>
  removeHistory(): Promise<void>
  /** Deletes one day of the import, or everything without a date. */
  removeHistoryDay(localDate: string | null): Promise<void>
  /** Adds players not already listed. Can also retire the demo passers. */
  addPlayers(input: { displayName: string; jersey: string }[], retireDemo: boolean): Promise<number>
  apply(operation: Operation): Promise<'applied' | 'duplicate'>
  history(receptionId: string): Promise<Change[]>
  addDrill(practiceId: string, input: NewDrill): Promise<Drill>
  finishPractice(id: string): Promise<void>
  reopenPractice(id: string): Promise<void>
  /** Permanently deletes an unfinished practice and everything in it. */
  discardPractice(id: string): Promise<void>
  /** Permanently removes a finished practice and its reps. Only admins can do this for a team. */
  deletePractice(id: string): Promise<void>
  listLineups(): Promise<SavedLineup[]>
  saveLineup(lineup: Omit<SavedLineup, 'updatedAt'>): Promise<SavedLineup>
  deleteLineup(id: string): Promise<void>
  listAvailability(): Promise<Availability[]>
  /** null means they can play. */
  setAvailability(playerId: string, status: AvailabilityStatus | null): Promise<void>
  exportData(): Promise<BackupData>
  restoreData(data: BackupData): Promise<RestoreResult>
}

export class ValidationError extends Error {
  override name = 'ValidationError'
}
export class StaleRevisionError extends Error {
  override name = 'StaleRevisionError'
}
