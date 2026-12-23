import type { DexiePracticeRepository } from '../storage/dexieRepository'
import { isDemo } from '../storage/dexieRepository'
import type { BackupData, Player, Reception } from '../storage/types'

export interface LocalPractice {
  id: string
  localDate: string
  drillNames: string
  reps: number
  /** Every passer is one of the built-in demo passers, so this was probably a test. */
  demo: boolean
}

/** Practices recorded on this device before signing in, and not yet in the team's data. */
export async function localPractices(local: DexiePracticeRepository, team: DexiePracticeRepository): Promise<LocalPractice[]> {
  const [bundles, players, here] = await Promise.all([local.listBundles(), local.listPlayers(), team.db.practices.toCollection().primaryKeys()])
  const demo = new Set(players.filter(isDemo).map((p) => p.id))
  return bundles.filter((b) => !here.includes(b.practice.id)).map(({ practice, drills, receptions }) => {
    const reps = receptions.filter((r) => r.voidedAt === null)
    return {
      id: practice.id, localDate: practice.localDate, drillNames: drills.map((d) => d.name).join(', '), reps: reps.length,
      demo: reps.every((r) => demo.has(r.playerId)),
    }
  }).reverse()
}

const sameName = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase()

/** Copies chosen practices to the team. The originals stay on the device, unchanged. */
export async function bringPractices(
  local: DexiePracticeRepository, team: DexiePracticeRepository, chosen: ReadonlySet<string>, canAddPlayers: boolean,
): Promise<number> {
  const data = await local.exportData()
  const roster = await team.listPlayers()
  const drills = data.drills.filter((d) => chosen.has(d.practiceId))
  const drillIds = new Set(drills.map((d) => d.id))
  const used = new Set(drills.flatMap((d) => d.lineup.map((e) => e.playerId)))
  const teamId = (await team.initialize()).id

  // The same person has a different ID on each device, so match by name.
  const ids = new Map<string, string>()
  const added: Player[] = []
  for (const p of data.players.filter((x) => used.has(x.id))) {
    const match = roster.find((r) => sameName(r.displayName, p.displayName))
    if (match) ids.set(p.id, match.id)
    else if (canAddPlayers) added.push({ ...p, teamId, active: p.active && !isDemo(p) })
  }
  const swap = <T extends { playerId: string }>(x: T): T => ({ ...x, playerId: ids.get(x.playerId) ?? x.playerId })
  const swapRep = (r: Reception | null) => (r ? swap(r) : null)
  const moved: BackupData = {
    teams: [], players: added, importBatches: [], historicalReps: [], historicalCounts: [], historicalStats: [], lineups: [], availability: [],
    practices: data.practices.filter((p) => chosen.has(p.id)),
    drills: drills.map((d) => ({ ...d, lineup: d.lineup.map(swap) })),
    receptions: data.receptions.filter((r) => drillIds.has(r.drillId)).map(swap),
    changes: data.changes.filter((c) => drillIds.has(c.drillId)).map((c) => ({ ...c, before: swapRep(c.before), after: swap(c.after) })),
  }
  return (await team.restoreData(moved)).added
}
