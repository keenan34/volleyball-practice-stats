import type { Change, Drill, HistoricalCount, HistoricalRep, HistoricalStat, ImportBatch, Player, Practice, Reception, Team } from '../storage/types'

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

export interface CloudDoc {
  /** 'roster', 'history' or 'practice-<id>'. */
  key: string
  version: number
  updatedAt: string
  updatedBy: string
  deleted: boolean
  data: unknown
}

/** The only door to the server. Tests use an in-memory one. */
export interface CloudStore {
  /** Everything changed after this time, oldest first. */
  changedSince(time: string | null): Promise<CloudDoc[]>
  get(key: string): Promise<CloudDoc | null>
  /** Saves only if the server still holds `expected`. Returns false if someone saved first. */
  put(key: string, expected: number, deleted: boolean, data: unknown): Promise<boolean>
}

export class AccessDenied extends Error {}
export class Offline extends Error {}
