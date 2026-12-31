import { SET_NAMES_KEY } from '../scouting/setNames'
import { isScoutingKey } from '../scouting/sharing'
import type { Availability, Change, Drill, HistoricalCount, HistoricalRep, HistoricalStat, ImportBatch, Player, Practice, Reception, SavedLineup, Team } from '../storage/types'

export type Role = 'admin' | 'coach'
export const ROLE_LABEL: Record<Role, string> = { admin: 'Admin', coach: 'Coach' }

export interface Member {
  email: string
  name: string
  role: Role
}

/** One practice is one document, so a practice is always uploaded and downloaded whole. */
export interface PracticeData {
  practice: Practice
  drills: Drill[]
  receptions: Reception[]
  changes: Change[]
}
export interface RosterData {
  team: Team
  players: Player[]
}
export interface HistoryData {
  batches: ImportBatch[]
  reps: HistoricalRep[]
  counts: HistoricalCount[]
  /** Missing if saved by a version from before these were imported. */
  stats?: HistoricalStat[]
}

/** Every coach can change these, unlike the roster. */
export interface LineupData {
  lineups: SavedLineup[]
  availability: Availability[]
}

/**
 * Lineups are kept apart, in `plans`, opponents in `scouting`, and our names for set calls in `names`. Older versions of the app stop
 * syncing if they meet a document they do not know, and they never look there.
 */
export type CloudArea = 'docs' | 'plans' | 'scouting' | 'names'
export const areaOf = (key: string): CloudArea => (key === 'lineups' ? 'plans' : key === SET_NAMES_KEY ? 'names' : isScoutingKey(key) ? 'scouting' : 'docs')

export interface CloudDoc {
  /** 'roster', 'history', 'lineups', 'setnames', 'practice-<id>' or 'scout-<college>'. */
  key: string
  version: number
  updatedAt: string
  updatedBy: string
  deleted: boolean
  data: unknown
}

/** The only door to the server. Tests use an in-memory one. */
export interface CloudStore {
  /** Everything in one area changed after this time, oldest first. */
  changedSince(time: string | null, area: CloudArea): Promise<CloudDoc[]>
  get(key: string): Promise<CloudDoc | null>
  /** Saves only if the server still holds `expected`. Returns false if someone saved first. */
  put(key: string, expected: number, deleted: boolean, data: unknown): Promise<boolean>
}

export class AccessDenied extends Error {}
export class Offline extends Error {}
