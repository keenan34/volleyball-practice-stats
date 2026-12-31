import { compareRoster } from './opponentRoster'
import { NOTE_LENGTH } from './sharing'
import type { CourtShot, RotationRow, ScoutedPlayer, ScoutingReport, ShotSkill } from './types'

export interface ZoneBucket {
  zone: 1 | 2 | 3 | 4 | 5 | 6
  label: string
  /** Grid position on the receiving half: col 0..2 (left..right), row 0..1 (front..back). */
  col: 0 | 1 | 2
  row: 0 | 1
  count: number
  pct: number
  kills: number
  good: number
  errors: number
}

export interface ZoneSummary {
  total: number
  inCourt: number
  outOfBounds: number
  /** Block touches. Their landing spots are guesses, so no zone counts them. */
  guesses: number
  zones: ZoneBucket[]
}

export interface ScoutHighlight {
  tag: 'Rotation' | 'Serve Plan' | 'Block / Defense' | 'Setter Alert' | 'Danger Server'
  tone: 'strong' | 'middle' | 'low'
  title: string
  detail: string
}

/**
 * Counts where balls landed on our half (y >= 50) in the six zones, numbered as our players know them.
 * The map is drawn from behind our end line, facing the net: zone 5 is back left, 1 is back right.
 */
export function computeZoneSummary(shots: readonly CourtShot[]): ZoneSummary {
  const buckets: ZoneBucket[] = [
    { zone: 4, label: 'Front Left', col: 0, row: 0, count: 0, pct: 0, kills: 0, good: 0, errors: 0 },
    { zone: 3, label: 'Front Mid', col: 1, row: 0, count: 0, pct: 0, kills: 0, good: 0, errors: 0 },
    { zone: 2, label: 'Front Right', col: 2, row: 0, count: 0, pct: 0, kills: 0, good: 0, errors: 0 },
    { zone: 5, label: 'Back Left', col: 0, row: 1, count: 0, pct: 0, kills: 0, good: 0, errors: 0 },
    { zone: 6, label: 'Back Mid', col: 1, row: 1, count: 0, pct: 0, kills: 0, good: 0, errors: 0 },
    { zone: 1, label: 'Back Right', col: 2, row: 1, count: 0, pct: 0, kills: 0, good: 0, errors: 0 },
  ]

  let inCourt = 0
  let outOfBounds = 0
  let guesses = 0
  for (const s of shots) {
    if (s.guess) {
      guesses++
      continue
    }
    if (s.x2 < 0 || s.x2 > 100 || s.y2 < 50 || s.y2 > 100) {
      outOfBounds++
      continue
    }
    inCourt++
    const col: 0 | 1 | 2 = s.x2 < 33.33 ? 0 : s.x2 < 66.67 ? 1 : 2
    // 3m attack line is at y = 66.67
    const row: 0 | 1 = s.y2 < 66.67 ? 0 : 1
    const bucket = buckets[row * 3 + col]!
    bucket.count++
    if (s.outcome === 'kill') bucket.kills++
    if (s.outcome === 'good') bucket.good++
    if (s.outcome === 'error') bucket.errors++
  }

  for (const b of buckets) {
    b.pct = inCourt > 0 ? Math.round((b.count / inCourt) * 100) : 0
  }
  return { total: shots.length, inCourt, outOfBounds, guesses, zones: buckets }
}

export const fmtEff = (v: number | null): string =>
  v === null ? '—' : (v >= 0 ? v.toFixed(3).replace(/^0/, '') : `-${Math.abs(v).toFixed(3).replace(/^0/, '')}`)

export const fmtPct = (v: number | null, decimals = 0): string =>
  v === null ? '—' : `${v.toFixed(decimals)}%`

export const fmtIdx = (v: number | null): string =>
  v === null ? '—' : v.toFixed(2)

/** Generates concise, evidence-backed scouting highlights from a VolleyMetrics report. Players who left are not in them, and the rest have the number they wear now. */
export function buildHighlights(full: ScoutingReport, numbers: 'now' | 'report' = 'now'): ScoutHighlight[] {
  const change = full.roster && compareRoster(full.players, full.roster)
  const report = {
    ...full,
    players: full.players.flatMap((p) => {
      if (!change) return [p]
      const now = change.back.find((b) => b.player === p)?.now
      return now ? [numbers === 'now' ? { ...p, jersey: now.jersey } : p] : []
    }),
  }
  const out: ScoutHighlight[] = []

  // 1. Weakest & strongest rotation
  const rots = [...report.rotations].filter((r) => r.soPct !== null || r.pointDiff !== 0)
  if (rots.length > 0) {
    const worst = [...rots].sort((a, b) => a.pointDiff - b.pointDiff || (a.soPct ?? 100) - (b.soPct ?? 100))[0]!
    const best = [...rots].sort((a, b) => b.pointDiff - a.pointDiff || (b.soPct ?? 0) - (a.soPct ?? 0))[0]!
    const title = worst.pointDiff < 0
      ? `Trap them in Rotation ${worst.rotation}`
      : `Lowest-margin rotation: R${worst.rotation}`
    out.push({
      tag: 'Rotation',
      tone: 'low',
      title,
      detail: `Softest rotation at ${worst.pointDiff > 0 ? '+' : ''}${worst.pointDiff} pt diff, ${fmtPct(worst.fbsoPct)} FBSO, ${fmtPct(worst.soPct)} sideout${worst.fbsoEff !== null ? `, ${fmtEff(worst.fbsoEff)} FBSO eff` : ''}. Strongest is R${best.rotation} (${fmtPct(best.soPct)} sideout, ${best.pointDiff > 0 ? '+' : ''}${best.pointDiff} diff).`,
    })
  }

  // 2. Serve strategy (Jump vs Jump Float + primary targets / avoids)
  const passers = report.players.filter((p) => p.reception.attempts >= 25 && p.reception.index !== null)
  const highVolPassers = passers.filter((p) => p.reception.attempts >= 80)
  const sortedPassers = [...passers].sort((a, b) => (a.reception.index ?? 4) - (b.reception.index ?? 4))
  const targets = sortedPassers.slice(0, 2)
  const avoidPool = highVolPassers.length > 0 ? highVolPassers : passers
  const avoid = [...avoidPool].sort((a, b) => (b.reception.index ?? 0) - (a.reception.index ?? 0))[0]
  const jumpGp = report.totals.jumpGoodPassPct
  const jfGp = report.totals.jumpFloatGoodPassPct
  if (targets.length > 0 || (jumpGp !== null && jfGp !== null)) {
    const serveParts: string[] = []
    if (targets.length > 0) {
      serveParts.push(
        `Target ${targets.map((p) => `#${p.jersey} ${p.name} (${fmtIdx(p.reception.index)} idx, ${fmtPct(p.reception.errorAndOverpassPct)} E/OP on ${p.reception.attempts})`).join(' and ')}.`,
      )
    }
    if (avoid && !targets.includes(avoid)) {
      serveParts.push(`Avoid #${avoid.jersey} ${avoid.name} (${fmtIdx(avoid.reception.index)} idx, ${fmtPct(avoid.reception.goodPassPct, 0)} GP% on ${avoid.reception.attempts}).`)
    }
    if (jumpGp !== null && jfGp !== null && Math.abs(jumpGp - jfGp) >= 6) {
      const weaker = jumpGp < jfGp ? `jump spin (${fmtPct(jumpGp, 1)} GP% vs ${fmtPct(jfGp, 1)} on floats)` : `jump floats (${fmtPct(jfGp, 1)} GP% vs ${fmtPct(jumpGp, 1)} on spin)`
      serveParts.push(`Team passes much worse against ${weaker}.`)
    }
    out.push({
      tag: 'Serve Plan',
      tone: 'strong',
      title: targets[0] ? `Serve #${targets[0].jersey} ${targets[0].name}` : 'Serve pressure split',
      detail: serveParts.join(' '),
    })
  }

  // 3. Setter dump alert
  const setters = report.players.filter((p) => p.role === 'SETTERS' && p.attack.attempts >= 25)
  const dumpRots = report.rotations.filter((r) => (r.dumpPct ?? 0) >= 10)
  if (setters[0] && (setters[0].attack.attempts >= 40 || dumpRots.length > 0)) {
    const s = setters[0]
    const rotSummary = dumpRots.length > 0
      ? ` Dumps ${dumpRots.map((r) => `${r.dumpPct}% in R${r.rotation}`).join(', ')}.`
      : ''
    out.push({
      tag: 'Setter Alert',
      tone: 'middle',
      title: `Watch #${s.jersey} ${s.name} on 2nd ball`,
      detail: `${s.attack.attempts} attack attempts at ${fmtEff(s.attack.eff)} eff (${s.attack.kills} ${s.attack.kills === 1 ? 'kill' : 'kills'}, ${s.attack.errors} ${s.attack.errors === 1 ? 'error' : 'errors'}).${rotSummary}`,
    })
  }

  // 4. Key attackers & out-of-system drop-off
  const hitters = report.players
    .filter((p) => p.role !== 'SETTERS' && p.role !== 'LIBEROS' && p.attack.attempts >= 50)
    .sort((a, b) => (b.attack.eff ?? -1) - (a.attack.eff ?? -1))
  const volume = [...hitters].sort((a, b) => b.attack.attempts - a.attack.attempts)
  const hut = report.setTypes.find((s) => s.name.toLowerCase() === 'hut')
  if (hitters.length > 0) {
    const top = hitters[0]!
    const highVol = volume[0]!
    const parts = [
      `Most efficient: #${top.jersey} ${top.name} (${fmtEff(top.attack.eff)}, ${fmtPct(top.attack.killPct, 1)} kill% on ${top.attack.attempts} att).`,
    ]
    if (highVol.id !== top.id) {
      parts.push(`Highest volume: #${highVol.jersey} ${highVol.name} (${highVol.attack.attempts} att at ${fmtEff(highVol.attack.eff)}).`)
    }
    if (hut && hut.eff !== null && hut.attempts >= 40) {
      parts.push(`Out-of-system Hut sets drop to ${fmtEff(hut.eff)} (${hut.attempts} att).`)
    }
    out.push({
      tag: 'Block / Defense',
      tone: 'middle',
      title: `Key blockers’ focus: #${top.jersey} ${top.name}`,
      detail: parts.join(' '),
    })
  }

  // 5. Toughest server (point-scoring leader + ace volume leader if different)
  const servers = report.players
    .filter((p) => p.serve.attempts >= 40 && p.serve.pointScoringPct !== null)
    .sort((a, b) => (b.serve.pointScoringPct ?? 0) - (a.serve.pointScoringPct ?? 0))
  const aceLeader = [...servers].sort((a, b) => b.serve.aces - a.serve.aces)[0]
  if (servers[0]) {
    const srv = servers[0]
    const aceNote =
      aceLeader && aceLeader.id !== srv.id && aceLeader.serve.aces >= 15
        ? ` Top ace threat: #${aceLeader.jersey} ${aceLeader.name} (${aceLeader.serve.aces} aces, ${fmtPct(aceLeader.serve.pointScoringPct, 1)} PS% on ${aceLeader.serve.attempts}).`
        : ''
    out.push({
      tag: 'Danger Server',
      tone: 'low',
      title: `Prepare pass unit for #${srv.jersey} ${srv.name}`,
      detail: `Leads team at ${fmtPct(srv.serve.pointScoringPct, 1)} point-scoring % (${srv.serve.aces} aces, ${fmtPct(srv.serve.errorPct, 1)} errors on ${srv.serve.attempts} serves).${aceNote}`,
    })
  }

  return out
}

/** Starter editable bullets for the coach's match sheet. */
export function defaultCoachNotes(report: ScoutingReport): string[] {
  return buildHighlights(report).map((h) => `${h.title} — ${h.detail}`)
}

/** Automatic notes follow a change in the report. Notes a coach wrote or removed stay that way. */
export function refreshNotes(before: ScoutingReport, after: ScoutingReport): string[] {
  const text = (h: ScoutHighlight) => `${h.title} — ${h.detail}`
  const saved = (note: string) => note.trim().slice(0, NOTE_LENGTH)
  // Notes saved before numbers followed the roster still have the report's numbers.
  const old = new Map([...buildHighlights(before, 'report'), ...buildHighlights(before)].map((h) => [saved(text(h)), h.tag]))
  const next = new Map(buildHighlights(after).map((h) => [h.tag, text(h)]))
  return before.notes.flatMap((note) => {
    const tag = old.get(saved(note))
    return tag === undefined ? [note] : next.get(tag) ?? []
  })
}

export function rotationRank(rotations: readonly RotationRow[]): { weakest: RotationRow | null; strongest: RotationRow | null } {
  if (rotations.length === 0) return { weakest: null, strongest: null }
  const sorted = [...rotations].sort((a, b) => a.pointDiff - b.pointDiff || (a.soPct ?? 100) - (b.soPct ?? 100))
  return { weakest: sorted[0] ?? null, strongest: sorted[sorted.length - 1] ?? null }
}

export function primaryHitters(players: readonly ScoutedPlayer[]): ScoutedPlayer[] {
  return [...players]
    .filter((p) => p.attack.attempts >= 20)
    .sort((a, b) => b.attack.attempts - a.attack.attempts)
}

export function primaryPassers(players: readonly ScoutedPlayer[]): ScoutedPlayer[] {
  return [...players]
    .filter((p) => p.reception.attempts >= 15)
    .sort((a, b) => b.reception.attempts - a.reception.attempts)
}

export interface ServerRow {
  key: string
  playerId: string | null
  jersey: string
  player: string
  /** Exact name in report.shots when a serve chart exists, so clicking opens it directly. */
  chartPlayer: string | null
  serveType: string
  speed: string
  attempts: number
  acePct: number | null
  errorPct: number | null
  overpassPct: number | null
  psPct: number | null
  oppGoodPassPct: number | null
}

const normName = (s: string) =>
  s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^a-z0-9\s]/g, ' ').trim()

function matchScoutedPlayer(label: string, players: readonly ScoutedPlayer[]): ScoutedPlayer | null {
  const words = normName(label).split(/\s+/).filter(Boolean)
  if (words.length === 0) return null
  const last = words.at(-1)!
  const exact = players.filter((p) => normName(p.name) === normName(label))
  if (exact.length === 1) return exact[0]!
  const byLast = players.filter((p) => {
    const pw = normName(p.name).split(/\s+/).filter(Boolean)
    return pw.at(-1) === last || (pw.length === 1 && words.includes(pw[0]!))
  })
  return byLast.length === 1 ? byLast[0]! : null
}

/** Matches a hitter or server name from a table to its exact chart name in `shotPlayers`. */
export function findShotPlayer(label: string, shotPlayers: readonly string[]): string | null {
  const target = normName(label)
  if (!target) return null
  const exact = shotPlayers.find((s) => normName(s) === target)
  if (exact) return exact
  const words = target.split(/\s+/).filter(Boolean)
  const last = words.at(-1)!
  const hits = shotPlayers.filter((s) => {
    const sw = normName(s).split(/\s+/).filter(Boolean)
    return sw.at(-1) === last || sw.includes(last)
  })
  return hits.length === 1 ? hits[0]! : null
}

/** Builds the Opponent Servers table from VolleyMetrics serve breakdowns + player-level Opp GP%. */
export function buildServerRows(report: ScoutingReport): ServerRow[] {
  const serveShotPlayers = [...new Set(report.shots.filter((s) => s.skill === 'serve' && s.player !== 'Team').map((s) => s.player))]
  if (report.serveBreakdowns.length > 0) {
    return report.serveBreakdowns
      .map((b, i): ServerRow => {
        const p = matchScoutedPlayer(b.player, report.players)
        return {
          key: `${b.player}|${b.serveType}|${i}`,
          playerId: p?.id ?? null,
          jersey: p?.jersey ?? '',
          player: b.player,
          chartPlayer: findShotPlayer(b.player, serveShotPlayers),
          serveType: b.serveType,
          speed: b.speed,
          attempts: b.attempts,
          acePct: b.acePct,
          errorPct: b.errorPct,
          overpassPct: b.overpassPct,
          psPct: b.psPct,
          oppGoodPassPct: p?.serve.oppGoodPassPct ?? null,
        }
      })
      .sort((a, b) => b.attempts - a.attempts)
  }
  return report.players
    .filter((p) => p.serve.attempts > 0)
    .map((p): ServerRow => ({
      key: p.id,
      playerId: p.id,
      jersey: p.jersey,
      player: p.name,
      chartPlayer: findShotPlayer(p.name, serveShotPlayers),
      serveType: '—',
      speed: '',
      attempts: p.serve.attempts,
      acePct: p.serve.attempts > 0 ? Math.round((p.serve.aces / p.serve.attempts) * 1000) / 10 : null,
      errorPct: p.serve.errorPct,
      overpassPct: null,
      psPct: p.serve.pointScoringPct,
      oppGoodPassPct: p.serve.oppGoodPassPct,
    }))
    .sort((a, b) => b.attempts - a.attempts)
}

/** One-line defensive positioning (attacks) or serve damage (serves) summary from landing zones. */
export function zoneCallout(summary: ZoneSummary, skill: ShotSkill): string | null {
  if (summary.inCourt === 0) return null
  const ranked = [...summary.zones].filter((z) => z.count > 0).sort((a, b) => b.count - a.count)
  const first = ranked[0]
  if (!first) return null
  const second = ranked[1]
  if (skill === 'attack') {
    const firstKillPct = Math.round((first.kills / first.count) * 100)
    if (second && second.pct >= 18) {
      const topTwoPct = first.pct + second.pct
      return `${topTwoPct}% of in-court swings land in Zone ${first.zone} (${first.label.toLowerCase()}, ${first.pct}%) and Zone ${second.zone} (${second.label.toLowerCase()}, ${second.pct}%). Zone ${first.zone} converts at ${firstKillPct}% kills.`
    }
    return `Heavy focus on Zone ${first.zone} (${first.label.toLowerCase()}): ${first.pct}% of in-court swings (${firstKillPct}% kills).`
  }
  const dmg = (z: ZoneBucket) => Math.round(((z.kills + z.good) / z.count) * 100)
  const toughest = [...ranked].filter((z) => z.count >= 5).sort((a, b) => dmg(b) - dmg(a))[0]
  const toughNote =
    toughest && toughest.kills + toughest.good > 0
      ? ` Most damage in Zone ${toughest.zone} (${dmg(toughest)}% ace/tough).`
      : ''
  return `Targets Zone ${first.zone} (${first.label.toLowerCase()}) most at ${first.pct}% of in-court serves${second && second.pct >= 20 ? `, then Zone ${second.zone} (${second.pct}%)` : ''}.${toughNote}`
}
