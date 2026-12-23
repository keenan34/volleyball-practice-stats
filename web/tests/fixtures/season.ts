import type { Page } from '@playwright/test'
import { serializeBackup } from '../../src/storage/backup'
import type { BackupData, Player } from '../../src/storage/types'
import type { Grade, ServeType } from '../../src/scoring/scoring'

// Invented people and numbers. The first few names are awkward on purpose.
export const NAMES = [
  'Tobias Vandersteenhoven-Okonkwo', 'Milo Hart', 'Jonah Pell', 'José Ibáñez', 'Reed Calloway', 'Sam Okafor', 'Theo Lindqvist', 'Cass Whitlock',
  'Dario Fenn', 'Ezra Quill', 'Finn Marlowe', 'Gus Tennant', 'Hollis Baird', 'Ivo Strand', 'Jude Ashby', 'Kit Rowan', 'Lars Emmett',
]
export const TEAM = 'local-team'
const id = (i: number) => `season-player-${i}`

/** Seventeen players and twelve practices: ties, small samples, missing skills, −1.000 and a long record. */
export function season(photos: string[] = []): BackupData {
  let seed = 7
  const random = () => (seed = (seed * 48271) % 2147483647) / 2147483647
  const at = (d: string, i = 0) => new Date(Date.parse(`${d}T22:00:00Z`) + i * 4000).toISOString()
  const players: Player[] = NAMES.map((displayName, i) => ({
    id: id(i), teamId: TEAM, displayName, jersey: i === 15 ? '' : String(i), active: i !== 16, createdAt: at('2026-08-20'),
    ...(i !== 9 ? { position: ['L/DS', 'OH/OPP', 'MB', 'S', 'OPP'][i % 5]!, height: `${5 + (i % 3 ? 1 : 0)}'${i % 12}"`, year: ['Fr.', 'So.', 'Jr.', 'Sr.'][i % 4]! } : {}), ...(photos.length && i % 3 !== 2 ? { photo: photos[i % photos.length] } : {}),
  }))
  const skill = (i: number, serve: ServeType) => 0.35 + ((i * 7) % 13) / 24 + (serve === 'float' ? 0.12 : 0)
  const data: BackupData = {
    teams: [{ id: TEAM, name: 'Example team', timeZone: 'America/Chicago', settings: { targets: { float: { low: 1.775, strong: 2.15 }, topspin: { low: 1.67, strong: 2 } }, minReps: 20 } }],
    players, practices: [], drills: [], receptions: [], changes: [], historicalReps: [], historicalCounts: [], historicalStats: [], lineups: [], availability: [],
    importBatches: [{ id: 'season-batch', fileName: 'example.xlsx', importedAt: at('2026-09-01') }],
  }
  for (let n = 0; n < 12; n++) {
    const day = new Date(Date.UTC(2026, 8, 3 + n * 4)).toISOString().slice(0, 10)
    const [practiceId, drillId] = [`season-practice-${n}`, `season-drill-${n}`]
    data.practices.push({ id: practiceId, teamId: TEAM, localDate: day, status: 'finished', startedAt: at(day), finishedAt: at(day, 900) })
    data.drills.push({
      id: drillId, practiceId, type: 'serve-receive', name: n === 11 ? 'Serve receive against the second lineup, long rotation' : 'Serve receive', selectedServeType: 'float', status: 'finished', position: 0,
      lineup: players.slice(0, 16).map((p) => ({ playerId: p.id, label: p.displayName, jersey: p.jersey, active: true })),
    })
    let sequence = 0
    for (let i = 0; i < 16; i++) {
      if (i === 5) continue // Never passes.
      const each = i === 11 ? (n < 2 ? 1 : 0) : 5
      for (const serveType of ['float', 'topspin'] as const) {
        for (let k = 0; k < each; k++) {
          const roll = random() * 0.5 + skill(i, serveType) * 0.75
          const grade: Grade = roll > 0.72 ? 3 : roll > 0.52 ? 2 : roll > 0.34 ? 1 : 0
          sequence++
          data.receptions.push({ id: `season-rep-${n}-${sequence}`, drillId, playerId: id(i), serveType, grade, sequence, capturedAt: at(day, sequence), revision: 1, voidedAt: null })
        }
      }
    }
  }
  const stat = (i: number, kind: 'attack' | 'serve' | 'short-court', context: 'in' | 'medium' | 'out' | null, good: number, bad: number, total: number) =>
    data.historicalStats.push({ id: `season-stat-${data.historicalStats.length}`, batchId: 'season-batch', playerId: id(i), kind, context, good, bad, total, sourceCell: 'A1' })
  for (let i = 0; i < 17; i++) {
    if (i !== 4 && i !== 12) {
      const swings = i === 11 ? 4 : 24 + ((i * 11) % 40)
      const kills = Math.round(swings * (0.32 + ((i * 5) % 11) / 40))
      stat(i, 'attack', 'in', kills, Math.round(swings * 0.1), swings)
      stat(i, 'attack', 'out', 2, 3, 9)
    }
    if (i === 6) stat(i, 'serve', null, 0, 21, 21) // The longest number: −1.000.
    else if (i !== 9) stat(i, 'serve', null, (i * 3) % 7, 2 + ((i * 5) % 9), 40 + i)
    stat(i, 'short-court', null, i === 0 ? 101 : 8 + ((i * 7) % 12), i === 0 ? 100 : i === 3 ? 8 + ((3 * 7) % 12) : 6 + ((i * 5) % 11), 0)
  }
  for (const s of data.historicalStats) if (s.kind === 'short-court') s.total = s.good + s.bad
  return data
}

/** Draws made-up portraits, then loads the season through the app's own restore. */
export async function loadSeason(page: Page, withPhotos = true): Promise<void> {
  await page.goto('/#/backup')
  const photos = !withPhotos ? [] : await page.evaluate(() => ['#c98f6b', '#8a5a3c', '#e2b48c', '#5c3b28'].map((skin, i) => {
    const c = Object.assign(document.createElement('canvas'), { width: 240, height: 240 })
    const g = c.getContext('2d')!
    g.fillStyle = ['#2f3136', '#3a3d44', '#26282c', '#44474f'][i]!; g.fillRect(0, 0, 240, 240)
    g.fillStyle = '#e31937'; g.beginPath(); g.ellipse(120, 250, 100, 74, 0, 0, 7); g.fill()
    g.fillStyle = skin; g.fillRect(98, 140, 44, 48); g.beginPath(); g.ellipse(120, 104, 46, 58, 0, 0, 7); g.fill()
    g.fillStyle = '#1c1410'; g.beginPath(); g.ellipse(120, 66, 49, 30, 0, Math.PI, 0); g.fill()
    return c.toDataURL('image/jpeg', 0.8)
  }))
  await page.getByLabel('Choose backup file').setInputFiles({ name: 'season.json', mimeType: 'application/json', buffer: Buffer.from(serializeBackup(season(photos))) })
  await page.getByRole('button', { name: 'Restore this backup' }).click()
  await page.getByText('Added 12 practices.').waitFor()
}
