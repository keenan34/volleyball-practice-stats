import { isGrade, isServeType } from '../scoring/scoring'
import { isDetail } from '../roster/details'
import { isPhoto } from '../roster/photo'
import { isLineup } from './lineupRules'
import { settingsProblem } from './settings'
import { ValidationError, type BackupData } from './types'

const FORMAT = 'volleyball-practice-stats'
/** Version 2 added Excel history 3 its other stats, and 4 lineups and who can play. Older files still restore. */
const VERSION = 4
const TABLES = ['teams', 'players', 'practices', 'drills', 'receptions', 'changes', 'importBatches', 'historicalReps', 'historicalCounts', 'historicalStats', 'lineups', 'availability'] as const
const ADDED_IN: Partial<Record<(typeof TABLES)[number], number>> = { importBatches: 2, historicalReps: 2, historicalCounts: 2, historicalStats: 3, lineups: 4, availability: 4 }

const isRemoved = (v: unknown): boolean => {
  const r = v as { reps?: unknown; counts?: unknown; stats?: unknown } | null
  return typeof r === 'object' && r !== null && Array.isArray(r.reps) && r.reps.every((k) => typeof k === 'string') &&
    [r.counts, r.stats].every((list) => Array.isArray(list) && list.every((x) => typeof x === 'object' && x !== null && typeof (x as { playerId?: unknown }).playerId === 'string'))
}

type Row = Record<string, unknown>
const isRow = (v: unknown): v is Row => typeof v === 'object' && v !== null && !Array.isArray(v)
const text = (v: unknown): v is string => typeof v === 'string'
const time = (v: unknown): boolean => text(v) && !Number.isNaN(Date.parse(v))
const count = (v: unknown): boolean => Number.isInteger(v) && (v as number) >= 1

export const serializeBackup = (data: BackupData, now = new Date()): string =>
  JSON.stringify({ format: FORMAT, version: VERSION, exportedAt: now.toISOString(), data })

export const backupFilename = (now = new Date()): string =>
  `practice-stats-backup_${now.toISOString().replace(/[-:]/g, '').replace('.', '')}.json`

const isReception = (r: unknown): r is Row =>
  isRow(r) && text(r.id) && text(r.drillId) && text(r.playerId) && isServeType(r.serveType) &&
  isGrade(r.grade) && count(r.sequence) && count(r.revision) && time(r.capturedAt) &&
  (r.voidedAt === null || time(r.voidedAt))

const VALID: Record<(typeof TABLES)[number], (r: Row) => boolean> = {
  teams: (r) =>
    text(r.name) && text(r.timeZone) && (r.settings === undefined || settingsProblem(r.settings) === null),
  players: (r) =>
    text(r.teamId) && text(r.displayName) && text(r.jersey) && typeof r.active === 'boolean' && time(r.createdAt) &&
    (r.photo === undefined || isPhoto(r.photo)) &&
    [r.position, r.height, r.year].every((v) => v === undefined || isDetail(v)),
  practices: (r) =>
    text(r.teamId) && text(r.localDate) && /^\d{4}-\d{2}-\d{2}$/.test(r.localDate) &&
    (r.status === 'draft' || r.status === 'finished') && time(r.startedAt) &&
    (r.finishedAt === null || time(r.finishedAt)),
  drills: (r) =>
    text(r.practiceId) && r.type === 'serve-receive' && text(r.name) && isServeType(r.selectedServeType) &&
    (r.status === 'active' || r.status === 'finished') &&
    (r.position === undefined || (Number.isInteger(r.position) && (r.position as number) >= 0)) &&
    Array.isArray(r.lineup) &&
    r.lineup.every(
      (e) => isRow(e) && text(e.playerId) && text(e.label) && text(e.jersey) && typeof e.active === 'boolean',
    ),
  receptions: isReception,
  importBatches: (r) => text(r.fileName) && time(r.importedAt) && (r.removed === undefined || isRemoved(r.removed)),
  historicalReps: (r) =>
    text(r.batchId) && text(r.playerId) && isServeType(r.serveType) && isGrade(r.grade) && Number.isInteger(r.order) &&
    (r.localDate === null || (text(r.localDate) && /^\d{4}-\d{2}-\d{2}$/.test(r.localDate))) && text(r.sourceCell),
  historicalCounts: (r) =>
    text(r.batchId) && text(r.playerId) && isServeType(r.serveType) && text(r.sourceCell) &&
    (r.localDate === undefined || r.localDate === null || (text(r.localDate) && /^\d{4}-\d{2}-\d{2}$/.test(r.localDate))) &&
    [r.n0, r.n1, r.n2, r.n3].every((n) => Number.isInteger(n) && (n as number) >= 0),
  historicalStats: (r) =>
    text(r.batchId) && text(r.playerId) && text(r.sourceCell) &&
    (r.localDate === undefined || r.localDate === null || (text(r.localDate) && /^\d{4}-\d{2}-\d{2}$/.test(r.localDate))) &&
    (r.kind === 'attack' ? ['in', 'medium', 'out'].includes(r.context as string) : ['serve', 'short-court'].includes(r.kind as string) && r.context === null) &&
    [r.good, r.bad, r.total].every((n) => Number.isInteger(n) && (n as number) >= 0) &&
    (r.good as number) + (r.bad as number) <= (r.total as number),
  lineups: (r) => isLineup(r) && time(r.updatedAt),
  availability: (r) => (r.status === 'out' || r.status === 'limited') && time(r.since),
  changes: (r) =>
    text(r.receptionId) && text(r.drillId) && time(r.changedAt) &&
    ['create', 'correct', 'void', 'restore'].includes(r.action as string) &&
    (r.before === null || isReception(r.before)) && isReception(r.after) &&
    (r.groupId === undefined || text(r.groupId)),
}

/** Checks the whole file before anything is written, so a damaged backup changes nothing. */
export function parseBackup(json: string): { exportedAt: string; data: BackupData } {
  const damaged = (detail: string) => new ValidationError(`This backup is damaged (${detail}). Nothing was changed.`)
  let file: unknown
  try {
    file = JSON.parse(json)
  } catch {
    throw new ValidationError('This file is not a practice stats backup.')
  }
  if (!isRow(file) || file.format !== FORMAT) {
    throw new ValidationError('This file is not a practice stats backup.')
  }
  const { version } = file
  if (!Number.isInteger(version) || (version as number) < 1 || (version as number) > VERSION) {
    throw new ValidationError('This backup was made by a newer version of the app. Update the app first.')
  }
  if (!isRow(file.data) || !time(file.exportedAt)) throw damaged('missing data')

  const ids = {} as Record<(typeof TABLES)[number], Set<string>>
  for (const table of TABLES) {
    if ((version as number) < (ADDED_IN[table] ?? 1)) file.data[table] = []
    const rows = file.data[table]
    if (!Array.isArray(rows)) throw damaged(`no ${table}`)
    ids[table] = new Set()
    for (const row of rows as unknown[]) {
      if (!isRow(row) || !text(row.id) || !VALID[table](row)) throw damaged(`invalid entry in ${table}`)
      if (ids[table].has(row.id)) throw damaged(`repeated entry in ${table}`)
      ids[table].add(row.id)
    }
  }
  const data = file.data as unknown as BackupData
  if (data.practices.some((p) => !ids.teams.has(p.teamId)) || data.players.some((p) => !ids.teams.has(p.teamId))) {
    throw damaged('missing team')
  }
  if (data.drills.some((d) => !ids.practices.has(d.practiceId))) throw damaged('missing practice')
  const lineups = new Map(data.drills.map((d) => [d.id, new Set(d.lineup.map((e) => e.playerId))]))
  const sequences = new Set<string>()
  for (const rep of data.receptions) {
    if (!lineups.get(rep.drillId)?.has(rep.playerId)) throw damaged('a rep has no matching passer')
    const key = `${rep.drillId}/${rep.sequence}`
    if (sequences.has(key)) throw damaged('two reps share a position')
    sequences.add(key)
  }
  if (data.changes.some((c) => !ids.receptions.has(c.receptionId) || !ids.drills.has(c.drillId))) {
    throw damaged('history without a rep')
  }
  if (
    data.importBatches.length > 1 ||
    [...data.historicalReps, ...data.historicalCounts, ...data.historicalStats].some((r) => !ids.importBatches.has(r.batchId) || !ids.players.has(r.playerId))
  ) {
    throw damaged('Excel history does not match')
  }
  return { exportedAt: file.exportedAt as string, data }
}
