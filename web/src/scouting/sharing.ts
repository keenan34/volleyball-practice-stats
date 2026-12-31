import { strFromU8, strToU8, unzlibSync, zlibSync } from 'fflate'
import { isOpponentRoster } from './opponentRoster'
import { isStaffReceiveList, mergeStaffReceive } from './staffReceive'
import type { CourtShot, ScoutingReport } from './types'

export const NOTE_LENGTH = 300

/** Named after the college, so a second import of it updates the first, on any device. */
export function scoutingId(teamName: string): string {
  const name = teamName.normalize('NFD').toLowerCase().replace(/\s+(wo)?men[’']?s$/, (m, wo) => (wo ? m : ''))
  return `scout-${name.replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'opponent'}`
}
export const isScoutingKey = (key: string): boolean => key.startsWith('scout-')

/** What the server holds. A season has about 11,000 shots, more than one document can carry unless they are packed. */
export interface ScoutingData {
  report: Omit<ScoutingReport, 'shots'>
  shots: string
}

export function packReport({ shots, ...report }: ScoutingReport): ScoutingData {
  const bytes = zlibSync(strToU8(JSON.stringify(shots)))
  let text = ''
  for (let i = 0; i < bytes.length; i += 0x8000) text += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return { report, shots: btoa(text) }
}

export function unpackReport(data: ScoutingData): ScoutingReport {
  let shots: unknown
  try {
    shots = JSON.parse(strFromU8(unzlibSync(Uint8Array.from(atob(data.shots), (c) => c.charCodeAt(0)))))
  } catch {
    throw new Error('A scouting report from the team is damaged.')
  }
  const report = { ...data.report, shots }
  if (!isReport(report)) throw new Error('A scouting report from the team is damaged.')
  return report
}

const isShot = (s: CourtShot) =>
  typeof s === 'object' && s !== null && [s.x1, s.y1, s.x2, s.y2].every(Number.isFinite) && (s.skill === 'attack' || s.skill === 'serve') &&
  typeof s.player === 'string' && typeof s.category === 'string' && ['kill', 'good', 'inplay', 'error'].includes(s.outcome)

function isReport(v: object): v is ScoutingReport {
  const r = v as ScoutingReport
  return [r.id, r.teamName, r.teamCode, r.importedAt, r.updatedAt].every((x) => typeof x === 'string') &&
    [r.matches, r.players, r.rotations, r.setTypes, r.serveBreakdowns, r.conference, r.shots].every(Array.isArray) &&
    typeof r.totals === 'object' && r.totals !== null &&
    r.players.every((p) => typeof p?.name === 'string' && !!p.attack && !!p.serve && !!p.reception) &&
    Array.isArray(r.notes) && r.notes.every((n) => typeof n === 'string') && r.shots.every(isShot) &&
    (r.roster === undefined || isOpponentRoster(r.roster)) &&
    (r.staffReceive === undefined || isStaffReceiveList(r.staffReceive))
}

/** The later import wins, and bench notes added or removed on either device are kept that way. */
export function mergeScouting(base: ScoutingData | null, mine: ScoutingData, theirs: ScoutingData): ScoutingData {
  const [b, m, t] = [base?.report.notes ?? [], mine.report.notes, theirs.report.notes]
  const later = mine.report.importedAt > theirs.report.importedAt ? mine : theirs
  const notes = [...new Set([...t, ...m])].filter((n) => (b.includes(n) ? m.includes(n) && t.includes(n) : true))
  const updatedAt = mine.report.updatedAt > theirs.report.updatedAt ? mine.report.updatedAt : theirs.report.updatedAt
  const rosters = [mine.report.roster, theirs.report.roster].filter((r) => r !== undefined).sort((x, y) => y.savedAt.localeCompare(x.savedAt))
  const staffReceive = mergeStaffReceive(base?.report.staffReceive, mine.report.staffReceive, theirs.report.staffReceive)
  const report = { ...later.report, notes, updatedAt }
  if (rosters[0]) report.roster = rosters[0]
  if (staffReceive) report.staffReceive = staffReceive
  else delete report.staffReceive
  return { shots: later.shots, report }
}
