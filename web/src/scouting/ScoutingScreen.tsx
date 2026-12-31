import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Icon } from '../app/Icon'
import { message, useLoad } from '../app/hooks'
import { Confirm, Page } from '../app/ui'
import { TEAM_DATA_EVENT, useTeam } from '../cloud/session'
import { formatGrade, type PassingMetrics } from '../scoring/scoring'
import type { DexiePracticeRepository } from '../storage/dexieRepository'
import { CourtHeatmap } from './CourtHeatmap'
import {
  buildHighlights,
  buildServerRows,
  computeZoneSummary,
  defaultCoachNotes,
  findShotPlayer,
  fmtEff,
  fmtIdx,
  fmtPct,
  primaryHitters,
  primaryPassers,
  rotationRank,
  zoneCallout,
  type ServerRow,
} from './insights'
import { compareRoster, newFor, onRoster, rosterDetails } from './opponentRoster'
import { parseVolleyMetricsPdf } from './pdfParser'
import { RenameSets } from './RenameSets'
import { RosterCheck } from './RosterCheck'
import { noteWithOurName, setCalls } from './setNames'
import { NOTE_LENGTH } from './sharing'
import { StaffReceiveSheet } from './StaffReceiveSheet'
import { summarizeStaffReceive, type StaffReceiveSummary } from './staffReceive'
import type {
  OpponentPlayer,
  ScoutedPlayer,
  ScoutingReport,
  ShotOutcome,
  ShotPhase,
  ShotSkill,
  StaffReceiveEntry,
} from './types'

type SubTab = 'scout' | 'heatmaps' | 'tables'
type FullView = 'all' | 'attack' | 'serve'
type TableSort = { key: string; desc: boolean } | null

const toggleSort = (cur: TableSort, key: string, defaultDesc = true): TableSort =>
  cur?.key === key ? { key, desc: !cur.desc } : { key, desc: defaultDesc }

function sortRows<T>(rows: readonly T[], sort: TableSort, valueOf: (row: T, key: string) => number | string | null): T[] {
  if (!sort) return [...rows]
  const dir = sort.desc ? -1 : 1
  return [...rows].sort((a, b) => {
    const [va, vb] = [valueOf(a, sort.key), valueOf(b, sort.key)]
    const [ea, eb] = [va === null || va === '', vb === null || vb === '']
    if (ea || eb) return Number(ea) - Number(eb)
    if (typeof va === 'string' && typeof vb === 'string') return dir * va.localeCompare(vb)
    return dir * ((va as number) - (vb as number))
  })
}

function SortHead({
  label, col, sort, onSort, defaultDesc = true, title, num = false,
}: {
  label: string; col: string; sort: TableSort; onSort: (next: TableSort) => void; defaultDesc?: boolean; title?: string; num?: boolean
}) {
  const on = sort?.key === col
  const aria = !on ? undefined : sort.desc ? ('descending' as const) : ('ascending' as const)
  return (
    <th aria-sort={aria} className={num ? 'num' : undefined}>
      <button type="button" className="scout-sort" title={title ?? `Sort by ${label}`} onClick={() => onSort(toggleSort(sort, col, defaultDesc))}>
        {label}<Icon name={on ? (sort.desc ? 'down' : 'up') : 'sort'} size={12} />
      </button>
    </th>
  )
}

interface PasserRowView {
  key: string
  player: ScoutedPlayer | null
  staff: StaffReceiveEntry | null
  staffSummary: StaffReceiveSummary | null
  jersey: string
  name: string
}

const Gone = () => <small className="tag-inline low">Gone</small>

/** New players have no numbers yet, but the coach should know they could be on the court. */
function NewPlayers({ players }: { players: readonly OpponentPlayer[] }) {
  if (players.length === 0) return null
  return (
    <div className="scout-new">
      <b>New, no numbers yet</b>
      <ul>{players.map((p) => <li key={`${p.jersey} ${p.name}`}>#{p.jersey} {p.name}<small>{rosterDetails(p)}</small></li>)}</ul>
    </div>
  )
}

/** Inline 1.5–3.0 passing-index dot gauge with team-average reference tick. */
function IndexMeter({ value, teamAvg, tone }: { value: number | null; teamAvg: number | null; tone: string }) {
  if (value === null) return null
  const pct = (v: number) => Math.max(4, Math.min(96, ((v - 1.5) / 1.5) * 100))
  return (
    <span className="scout-meter" aria-hidden="true">
      {teamAvg !== null && <em style={{ left: `${pct(teamAvg)}%` }} />}
      <i className={tone || 'mid'} style={{ left: `${pct(value)}%` }} />
    </span>
  )
}

/** Inline 0/1/2/3 grade distribution bar matching LFC's passing bars. */
function MiniGradeBar({ m }: { m: PassingMetrics }) {
  if (m.reps === 0) return null
  return (
    <span className="scout-gbar" aria-hidden="true">
      {m.n0 > 0 && <i className="g0" style={{ flexGrow: m.n0 }} />}
      {m.n1 > 0 && <i className="g1" style={{ flexGrow: m.n1 }} />}
      {m.n2 > 0 && <i className="g2" style={{ flexGrow: m.n2 }} />}
      {m.n3 > 0 && <i className="g3" style={{ flexGrow: m.n3 }} />}
    </span>
  )
}

/** Zero-centered diverging efficiency bar for opponent hitters. */
function EffBar({ value }: { value: number | null }) {
  if (value === null) return null
  const clamped = Math.max(-0.25, Math.min(0.5, value))
  // 0 sits at 33.3% so negative (-0.25..0) and positive (0..+0.50) share the same scale.
  const zero = 33.3
  const w = Math.abs(clamped / 0.75) * 100
  const left = clamped >= 0 ? zero : zero - w
  const cls = clamped >= 0.25 ? 'danger' : clamped <= 0.1 ? 'safe' : 'neutral'
  return (
    <span className="scout-effbar" aria-hidden="true">
      <em style={{ left: `${zero}%` }} />
      <i className={cls} style={{ left: `${left}%`, width: `${Math.max(2, w)}%` }} />
    </span>
  )
}

export function ScoutingScreen({ repository }: { repository: DexiePracticeRepository }) {
  const { data, error, reload } = useLoad(
    useCallback(async () => {
      const [reports, lineups, players, setNames] = await Promise.all([
        repository.listScoutingReports(),
        repository.listLineups(),
        repository.listPlayers(),
        repository.listSetNames(),
      ])
      return { reports, lineups, players, setNames }
    }, [repository]),
  )

  const { member, canManage, syncNow } = useTeam()
  // Another coach's import or note appears without leaving the screen.
  useEffect(() => {
    addEventListener(TEAM_DATA_EVENT, reload)
    return () => removeEventListener(TEAM_DATA_EVENT, reload)
  }, [reload])

  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [tab, setTab] = useState<SubTab>('scout')
  const [previewSkill, setPreviewSkill] = useState<ShotSkill>('attack')
  const [fullView, setFullView] = useState<FullView>('all')
  const [busy, setBusy] = useState(false)
  const [uploadErr, setUploadErr] = useState<string | null>(null)
  const [newNote, setNewNote] = useState('')
  const [removing, setRemoving] = useState(false)
  const [renaming, setRenaming] = useState(false)
  const [editingReceive, setEditingReceive] = useState(false)
  const [passerSort, setPasserSort] = useState<TableSort>(null)
  const [hitterSort, setHitterSort] = useState<TableSort>(null)
  const [serverSort, setServerSort] = useState<TableSort>(null)
  const [fullSort, setFullSort] = useState<TableSort>(null)
  const fileInput = useRef<HTMLInputElement>(null)

  // Heat map filters
  const [skill, setSkill] = useState<ShotSkill>('attack')
  const [playerFilter, setPlayerFilter] = useState<string>('Team')
  const [phase, setPhase] = useState<ShotPhase>('all')
  const [category, setCategory] = useState<string>('all')
  const [rotation, setRotation] = useState<number | 'all'>('all')
  const [outcome, setOutcome] = useState<ShotOutcome | 'all'>('all')

  const reports = data?.reports ?? []
  const ourNames = useMemo(() => new Map((data?.setNames ?? []).map((n) => [n.id, n.name])), [data?.setNames])
  const nameOf = useCallback((call: string) => ourNames.get(call) ?? call, [ourNames])
  const calls = useMemo(() => setCalls(data?.reports ?? []), [data?.reports])
  const active: ScoutingReport | null = useMemo(() => {
    if (reports.length === 0) return null
    return reports.find((r) => r.id === selectedId) ?? reports[0]!
  }, [reports, selectedId])

  useEffect(() => {
    if (active && selectedId === null) setSelectedId(active.id)
  }, [active, selectedId])

  const change = async (run: () => Promise<unknown>) => {
    try {
      setUploadErr(null)
      await run()
    } catch (e) {
      setUploadErr(message(e))
    }
    reload()
    syncNow()
  }

  const resetFilters = (nextSkill: ShotSkill = 'attack') => {
    setSkill(nextSkill)
    setPlayerFilter(nextSkill === 'attack' ? 'Team' : 'all')
    setPhase('all')
    setCategory('all')
    setRotation('all')
    setOutcome('all')
  }

  const jumpToAttackMap = (opts: { player?: string; setCall?: string; rot?: number }) => {
    setSkill('attack')
    setPlayerFilter(opts.player ?? 'Team')
    setPhase('all')
    setCategory(opts.setCall ?? 'all')
    setRotation(opts.rot ?? 'all')
    setOutcome('all')
    setTab('heatmaps')
  }

  const jumpToServeMap = (player?: string, serveType?: string) => {
    setSkill('serve')
    setPlayerFilter(player ?? 'all')
    setPhase('all')
    setCategory(serveType && serveType !== '—' ? serveType : 'all')
    setRotation('all')
    setOutcome('all')
    setTab('heatmaps')
  }

  const handleFile = async (file: File | undefined) => {
    if (!file) return
    if (!file.name.toLowerCase().endsWith('.pdf')) {
      setUploadErr('Choose a VolleyMetrics Full Tactical PDF file (.pdf).')
      return
    }
    setBusy(true)
    setUploadErr(null)
    try {
      const buffer = await file.arrayBuffer()
      const parsed = await parseVolleyMetricsPdf(buffer, file.name)
      const saved = await repository.saveScoutingReport({ ...parsed, notes: defaultCoachNotes(parsed) })
      setSelectedId(saved.id)
      resetFilters('attack')
      reload()
      syncNow()
    } catch (e) {
      setUploadErr(e instanceof Error ? e.message : 'Could not read that PDF.')
    } finally {
      setBusy(false)
      if (fileInput.current) fileInput.current.value = ''
    }
  }

  const handleAddNote = async () => {
    if (!active || !newNote.trim()) return
    const note = newNote
    setNewNote('')
    await change(() => repository.changeScoutingNotes(active.id, (notes) => [...notes, note]))
  }

  const handleRemoveNote = async (note: string) => {
    if (!active) return
    await change(() => repository.changeScoutingNotes(active.id, (notes) => notes.filter((n) => n !== note)))
  }

  const handleResetNotes = async () => {
    if (!active) return
    await change(() => repository.changeScoutingNotes(active.id, () => defaultCoachNotes(active)))
  }

  const handleDelete = async (id: string) => {
    if (selectedId === id) setSelectedId(null)
    await change(() => repository.deleteScoutingReport(id))
  }

  const attackShotPlayers = useMemo(() => {
    if (!active) return []
    return [...new Set(active.shots.filter((s) => s.skill === 'attack' && s.player !== 'Team').map((s) => s.player))]
  }, [active])

  const shotPlayers = useMemo(() => {
    if (!active) return []
    const set = new Set<string>()
    for (const s of active.shots) {
      if (s.skill !== skill) continue
      if (s.player !== 'Team') set.add(s.player)
    }
    return [...set]
  }, [active, skill])

  const categories = useMemo(() => {
    if (!active) return []
    const counts = new Map<string, number>()
    for (const s of active.shots) {
      if (s.skill !== skill) continue
      if (skill === 'attack' && rotation !== 'all') continue
      if (skill === 'attack' && playerFilter !== 'all' && s.player !== playerFilter) continue
      if (skill === 'attack' && playerFilter === 'Team' && s.rotation !== null) continue
      if (skill === 'serve' && playerFilter !== 'all' && s.player !== playerFilter) continue
      if (skill === 'attack' && playerFilter !== 'Team' && s.phase !== phase) continue
      counts.set(s.category, (counts.get(s.category) ?? 0) + 1)
    }
    return [...counts.entries()].sort((a, b) => b[1] - a[1])
  }, [active, skill, playerFilter, phase, rotation])

  const filteredShots = useMemo(() => {
    if (!active) return []
    return active.shots.filter((s) => {
      if (s.skill !== skill) return false
      if (outcome !== 'all' && s.outcome !== outcome) return false
      if (skill === 'serve') {
        if (playerFilter !== 'all' && s.player !== playerFilter) return false
        if (category !== 'all' && s.category !== category) return false
        return true
      }
      if (rotation !== 'all') {
        if (s.rotation !== rotation) return false
        if (phase !== 'all' && s.phase !== phase) return false
        return true
      }
      if (s.rotation !== null) return false
      if (playerFilter === 'Team') {
        if (s.player !== 'Team') return false
      } else if (playerFilter !== 'all') {
        if (s.player !== playerFilter) return false
        if (s.phase !== phase) return false
      } else {
        if (s.player === 'Team' || s.phase !== phase) return false
      }
      if (category !== 'all' && s.category !== category) return false
      return true
    })
  }, [active, skill, playerFilter, phase, category, rotation, outcome])

  const previewShots = useMemo(() => {
    if (!active) return []
    return previewSkill === 'attack'
      ? active.shots.filter((s) => s.skill === 'attack' && s.player === 'Team' && s.rotation === null)
      : active.shots.filter((s) => s.skill === 'serve')
  }, [active, previewSkill])
  const previewCallout = useMemo(() => zoneCallout(computeZoneSummary(previewShots), previewSkill), [previewShots, previewSkill])

  const rosterChange = useMemo(() => (active?.roster ? compareRoster(active.players, active.roster) : null), [active])
  const gone = useMemo(() => new Set(rosterChange?.gone.map((p) => p.id)), [rosterChange])
  const nowById = useMemo(() => new Map(rosterChange?.back.map((b) => [b.player.id, b.now])), [rosterChange])
  const jersey = (p: ScoutedPlayer) => nowById.get(p.id)?.jersey ?? p.jersey
  const heightYear = (p: ScoutedPlayer) => {
    const now = nowById.get(p.id)
    const text = now && [now.height, now.year, now.jersey !== p.jersey && `was #${p.jersey}`].filter(Boolean).join(' · ')
    return text ? <small className="player-now">{text}</small> : null
  }
  const chart = (name: string) => (rosterChange ? onRoster(name, rosterChange) : { now: null, gone: false })
  const selected = chart(playerFilter)

  const serveAcePct = (p: ScoutedPlayer) => (p.serve.attempts > 0 ? Math.round((p.serve.aces / p.serve.attempts) * 1000) / 10 : null)
  const fullEmptyCols = fullView === 'all' ? 15 : fullView === 'attack' ? 9 : 7

  const statRow = (p: ScoutedPlayer) => (
    <tr key={p.id}>
      <td><b>#{jersey(p)} {nowById.get(p.id)?.name ?? p.name}</b>{gone.has(p.id) && <Gone />}</td>
      {rosterChange && <><td>{nowById.get(p.id)?.height || '—'}</td><td>{nowById.get(p.id)?.year || '—'}</td></>}
      <td><small>{p.role}</small></td>
      <td className="num">{p.setsPlayed}</td>
      {fullView !== 'serve' && (
        <>
          <td className="num">{p.attack.attempts}</td>
          <td className="num">{p.attack.kills}</td>
          <td className="num">{fmtPct(p.attack.killPct, 1)}</td>
          <td className={`num ${(p.attack.eff ?? 0) >= 0.25 ? 'num-bad' : (p.attack.eff ?? 0) <= 0.1 ? 'num-good' : ''}`}><b>{fmtEff(p.attack.eff)}</b></td>
          <td className="num">{fmtEff(p.attack.fbEff)}</td>
          <td className="num">{fmtEff(p.attack.transEff)}</td>
          <td className="num">{fmtPct(p.attack.errorPct, 1)}</td>
          <td className="num">{fmtPct(p.attack.blockedPct, 1)}</td>
        </>
      )}
      {fullView !== 'attack' && (
        <>
          <td className="num">{p.serve.attempts}</td>
          <td className="num">{p.serve.aces}</td>
          <td className="num">{fmtPct(serveAcePct(p), 1)}</td>
          <td className="num">{fmtPct(p.serve.errorPct, 1)}</td>
          <td className={`num ${(p.serve.pointScoringPct ?? 0) >= 42 ? 'num-bad' : ''}`}><b>{fmtPct(p.serve.pointScoringPct, 1)}</b></td>
          <td className={`num ${p.serve.oppGoodPassPct !== null && p.serve.oppGoodPassPct <= 40 ? 'num-bad' : ''}`}>{fmtPct(p.serve.oppGoodPassPct, 1)}</td>
        </>
      )}
    </tr>
  )

  const highlights = useMemo(() => (active ? buildHighlights(active) : []), [active])
  const highlightByTitle = useMemo(() => new Map(highlights.map((h) => [h.title, h])), [highlights])
  const rotExtreme = useMemo(() => (active ? rotationRank(active.rotations) : { weakest: null, strongest: null }), [active])
  const maxRotDiff = useMemo(() => Math.max(10, ...(active?.rotations.map((r) => Math.abs(r.pointDiff)) ?? [10])), [active])
  const hitters = useMemo(() => (active ? primaryHitters(active.players) : []), [active])
  const maxHitterAtt = useMemo(() => Math.max(1, ...hitters.map((p) => p.attack.attempts)), [hitters])
  const totalSetAtt = useMemo(() => Math.max(1, ...(active ? [active.setTypes.reduce((n, s) => n + s.attempts, 0)] : [1])), [active])
  const passers = useMemo(() => (active ? primaryPassers(active.players) : []), [active])
  const serverRows = useMemo(() => (active ? buildServerRows(active) : []), [active])
  const hasStaffReceive = (active?.staffReceive?.length ?? 0) > 0

  const passerViews = useMemo((): PasserRowView[] => {
    if (!active) return []
    const staffById = new Map((active.staffReceive ?? []).map((e) => [e.id, e]))
    const used = new Set<string>()
    const list: PasserRowView[] = passers.map((p) => {
      const staff = staffById.get(p.id) ?? null
      if (staff) used.add(staff.id)
      return {
        key: p.id,
        player: p,
        staff,
        staffSummary: staff ? summarizeStaffReceive(staff) : null,
        jersey: jersey(p),
        name: p.name,
      }
    })
    for (const e of active.staffReceive ?? []) {
      if (used.has(e.id)) continue
      list.push({
        key: e.id,
        player: null,
        staff: e,
        staffSummary: summarizeStaffReceive(e),
        jersey: e.jersey,
        name: e.name,
      })
    }
    return list
  }, [active, passers, nowById])

  const sortedPassers = useMemo(
    () =>
      sortRows(passerViews, passerSort, (r, key) => {
        if (key === 'player') return r.name
        if (key === 'att') return r.player?.reception.attempts ?? null
        if (key === 'idx') return r.player?.reception.index ?? null
        if (key === 'staff') return r.staffSummary?.total.meanGrade ?? null
        if (key === 'gp') return r.player?.reception.goodPassPct ?? null
        if (key === 'eop') return r.player?.reception.errorAndOverpassPct ?? null
        if (key === 'spin') return r.player?.reception.jumpGoodPassPct ?? null
        if (key === 'float') return r.player?.reception.jumpFloatGoodPassPct ?? null
        return null
      }),
    [passerViews, passerSort],
  )

  const sortedHitters = useMemo(
    () =>
      sortRows(hitters, hitterSort, (p, key) => {
        if (key === 'player') return p.name
        if (key === 'role') return p.role
        if (key === 'att') return p.attack.attempts
        if (key === 'kills') return p.attack.kills
        if (key === 'killPct') return p.attack.killPct
        if (key === 'eff') return p.attack.eff
        if (key === 'errPct') return p.attack.errorPct
        if (key === 'blkPct') return p.attack.blockedPct
        return null
      }),
    [hitters, hitterSort],
  )

  const sortedServers = useMemo(
    () =>
      sortRows(serverRows, serverSort, (s: ServerRow, key) => {
        if (key === 'player') return s.player
        if (key === 'type') return s.serveType
        if (key === 'att') return s.attempts
        if (key === 'acePct') return s.acePct
        if (key === 'errPct') return s.errorPct
        if (key === 'opassPct') return s.overpassPct
        if (key === 'psPct') return s.psPct
        if (key === 'oppGp') return s.oppGoodPassPct
        return null
      }),
    [serverRows, serverSort],
  )

  const sortedFullPlayers = useMemo(() => {
    if (!active || !fullSort) return null
    return sortRows(active.players, fullSort, (p, key) => {
      if (key === 'player') return nowById.get(p.id)?.name ?? p.name
      if (key === 'height') return nowById.get(p.id)?.height ?? ''
      if (key === 'year') return nowById.get(p.id)?.year ?? ''
      if (key === 'role') return p.role
      if (key === 'sets') return p.setsPlayed
      if (key === 'att') return p.attack.attempts
      if (key === 'kills') return p.attack.kills
      if (key === 'killPct') return p.attack.killPct
      if (key === 'eff') return p.attack.eff
      if (key === 'fbEff') return p.attack.fbEff
      if (key === 'trEff') return p.attack.transEff
      if (key === 'errPct') return p.attack.errorPct
      if (key === 'blkPct') return p.attack.blockedPct
      if (key === 'srvAtt') return p.serve.attempts
      if (key === 'aces') return p.serve.aces
      if (key === 'acePct') return serveAcePct(p)
      if (key === 'srvErrPct') return p.serve.errorPct
      if (key === 'psPct') return p.serve.pointScoringPct
      if (key === 'oppGp') return p.serve.oppGoodPassPct
      return null
    })
  }, [active, fullSort, nowById])

  const zoneSummary = useMemo(() => computeZoneSummary(filteredShots), [filteredShots])
  const focusCallout = useMemo(() => zoneCallout(zoneSummary, skill), [zoneSummary, skill])

  const confRank = useMemo(() => {
    if (!active || active.conference.length === 0) return null
    const teams = active.conference.filter((c) => !/Avg/i.test(c.team) && c.eff !== null)
    const sorted = [...teams].sort((a, b) => (b.eff ?? -1) - (a.eff ?? -1))
    const idx = sorted.findIndex((c) => c.team.toLowerCase() === active.teamCode.toLowerCase())
    return idx >= 0 ? { rank: idx + 1, total: sorted.length } : null
  }, [active])

  const recordText = useMemo(() => {
    if (!active || active.matches.length === 0) return null
    let w = 0
    let l = 0
    for (const m of active.matches) {
      const [a, b] = m.result.split('-').map(Number)
      if (a !== undefined && b !== undefined && !Number.isNaN(a) && !Number.isNaN(b)) {
        if (a > b) w++
        else if (b > a) l++
      }
    }
    return w + l > 0 ? `${w}–${l}` : null
  }, [active])

  const mapTitle = useMemo(() => {
    if (!active) return 'Court Map'
    if (skill === 'serve') {
      const who = playerFilter === 'all' ? `${active.teamCode} All Servers` : playerFilter
      return `${who} — ${category === 'all' ? 'All Serves' : category}`
    }
    if (rotation !== 'all') {
      const ph = phase === 'all' ? 'FBSO + Transition' : phase === 'fbso' ? 'FBSO' : 'Transition'
      return `${active.teamCode} Rotation ${rotation} (${ph})`
    }
    const who = playerFilter === 'Team' ? `${active.teamCode} Team Attacks` : playerFilter === 'all' ? 'All Hitters' : playerFilter
    const cat = category === 'all' ? 'All Sets' : `${nameOf(category)} Sets`
    return `${who} — ${cat}`
  }, [active, skill, playerFilter, category, rotation, phase, nameOf])

  const playerNames = useMemo(
    () => new Map((data?.players ?? []).map((p) => [p.id, `${p.jersey ? `#${p.jersey} ` : ''}${p.displayName}`])),
    [data?.players],
  )

  return (
    <Page
      title="Opponent Scouting"
      actions={
        <div className="scout-head-actions">
          <input
            ref={fileInput}
            type="file"
            accept=".pdf,application/pdf"
            className="sr"
            onChange={(e) => void handleFile(e.target.files?.[0])}
          />
          <button type="button" className="primary" disabled={busy} onClick={() => fileInput.current?.click()}>
            <Icon name="download" />
            {busy ? 'Reading PDF…' : 'Import VolleyMetrics PDF'}
          </button>
          {active && tab === 'scout' && (
            <button type="button" onClick={() => window.print()}>
              Print 1-page scout
            </button>
          )}
        </div>
      }
    >
      {error && <p className="alert" role="alert">{error}</p>}
      {removing && active && (
        <Confirm
          title={`Remove ${active.teamName}?`}
          action="Remove"
          onCancel={() => setRemoving(false)}
          onConfirm={() => {
            setRemoving(false)
            void handleDelete(active.id)
          }}
        >
          <p>
            This deletes the report and its bench notes {member ? 'for all staff, on every device' : 'from this device'}. You can import the PDF again, but not the notes.
          </p>
        </Confirm>
      )}
      {renaming && (
        <RenameSets
          calls={calls}
          names={ourNames}
          shared={member !== null}
          onClose={() => setRenaming(false)}
          onSave={async (changes) => {
            await repository.renameSets(changes)
            reload()
            syncNow()
          }}
        />
      )}
      {editingReceive && active && (
        <StaffReceiveSheet
          report={active}
          shared={member !== null}
          onClose={() => setEditingReceive(false)}
          onSave={async (entries) => {
            await repository.saveStaffReceive(active.id, entries)
            reload()
            syncNow()
          }}
        />
      )}
      {uploadErr && <p className="alert" role="alert">{uploadErr}</p>}

      {reports.length === 0 ? (
        <section className="panel scout-empty">
          <div
            className="scout-dropzone"
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => {
              e.preventDefault()
              void handleFile(e.dataTransfer.files?.[0])
            }}
          >
            <Icon name="target" size={32} />
            <h2>Drop a VolleyMetrics Full Tactical PDF here</h2>
            <p className="quiet">
              In VolleyMetrics, go to <b>Reports → Full Tactical Report</b> for an opponent and download the PDF.{' '}
              {member ? 'All staff will see the results. The PDF itself is not uploaded.' : 'The app reads it on this device and does not upload it.'}
            </p>
            <button type="button" className="primary" disabled={busy} onClick={() => fileInput.current?.click()}>
              {busy ? 'Reading PDF…' : 'Choose PDF file'}
            </button>
          </div>
        </section>
      ) : (
        active && (
          <div className="scout-wrap">
            {/* Sub-navigation tabs matching Player Analytics + opponent switcher */}
            <div className="scout-nav-bar no-print">
              <div className="scout-tabs" role="group" aria-label="Scouting view">
                {([
                  ['scout', '1-Page Scout'],
                  ['heatmaps', 'Heat Maps'],
                  ['tables', 'Full Stats'],
                ] as const).map(([v, label]) => (
                  <button key={v} type="button" aria-pressed={tab === v} onClick={() => setTab(v)}>
                    {label}
                  </button>
                ))}
              </div>
              <div className="scout-opponents" role="group" aria-label="Saved opponents">
                {reports.map((r) => (
                  <button
                    key={r.id}
                    type="button"
                    className={r.id === active.id ? 'dark' : ''}
                    aria-pressed={r.id === active.id}
                    onClick={() => {
                      setSelectedId(r.id)
                      resetFilters('attack')
                      setPasserSort(null)
                      setHitterSort(null)
                      setServerSort(null)
                      setFullSort(null)
                    }}
                  >
                    <b>{r.teamCode}</b>
                    <span>{r.teamName.replace(/\s*Men[’']s$/i, '')}</span>
                  </button>
                ))}
              </div>
            </div>

            {/* Dark-to-Light Opponent Masthead + KPI Strip */}
            <section className="panel scout-masthead">
              <div className="scout-id-block">
                <div className="scout-id-art" aria-hidden="true" />
                <div className="scout-id-top">
                  <span className="scout-code-pill">{active.teamCode}</span>
                  {canManage && (
                    <button type="button" className="bare scout-id-remove no-print" onClick={() => setRemoving(true)}>
                      Remove
                    </button>
                  )}
                </div>
                <h2>{active.teamName}</h2>
                <p className="scout-id-meta">
                  {active.matchCount} matches ({active.totals.setsPlayed} sets)
                  {recordText && ` · ${recordText}`}
                  {confRank && ` · #${confRank.rank} of ${confRank.total} conf. eff`}
                </p>
              </div>
              <dl className="scout-kpis">
                <div>
                  <dt>Attack Eff</dt>
                  <dd>{fmtEff(active.totals.attackEff)}</dd>
                  <small>{fmtPct(active.totals.killPct, 1)} kill · {fmtPct(active.totals.blockedPct, 1)} blk</small>
                </div>
                <div>
                  <dt>FBSO / Sideout</dt>
                  <dd>{fmtPct(active.totals.fbsoPct)} / {fmtPct(active.totals.soPct)}</dd>
                  <small>Pt diff {active.totals.pointDiff > 0 ? `+${active.totals.pointDiff}` : active.totals.pointDiff}</small>
                </div>
                <div>
                  <dt>Pass Index</dt>
                  <dd>{fmtIdx(active.totals.passIndex)}</dd>
                  <small>{fmtPct(active.totals.goodPassPct, 1)} GP · {fmtPct(active.totals.errorAndOverpassPct, 1)} E/OP</small>
                </div>
                <div>
                  <dt>Spin vs Float GP%</dt>
                  <dd>{fmtPct(active.totals.jumpGoodPassPct, 1)} / {fmtPct(active.totals.jumpFloatGoodPassPct, 1)}</dd>
                  <small>Jump spin vs. float</small>
                </div>
                <div>
                  <dt>Serve Pressure</dt>
                  <dd>{fmtPct(active.totals.pointScoringPct, 1)} PS%</dd>
                  <small>
                    {active.totals.aces} aces · {fmtPct(active.totals.serveErrorPct, 1)} err
                    {active.totals.oppGoodPassPct !== null && ` · ${fmtPct(active.totals.oppGoodPassPct, 0)} Opp GP`}
                  </small>
                </div>
              </dl>
            </section>

            {/* TAB 1: 1-PAGE OPPONENT SCOUTING WORKSPACE */}
            {tab === 'scout' && (
              <div className="scout-workspace">
                {/* LEFT MAIN ANALYTICAL COLUMN */}
                <div className="scout-main">
                  {/* 1. Visual Rotation Matchup Strip (R1-R6) */}
                  <section className="panel scout-section" aria-label="Rotation matchup">
                    <div className="scout-sec-head">
                      <div>
                        <h3>Rotation Matchup</h3>
                        <p className="quiet">Point differential &amp; sideout % by rotation · click any rotation for its attack map</p>
                      </div>
                      {rotExtreme.weakest && (
                        <span className="badge low">
                          {rotExtreme.weakest.pointDiff < 0 ? 'Trap' : 'Lowest'}: R{rotExtreme.weakest.rotation}
                        </span>
                      )}
                    </div>
                    <div className="scout-rot-strip">
                      {active.rotations.map((r) => {
                        const isWeak = rotExtreme.weakest?.rotation === r.rotation
                        const isStrong = rotExtreme.strongest?.rotation === r.rotation
                        const mag = Math.min(50, (Math.abs(r.pointDiff) / maxRotDiff) * 50)
                        return (
                          <button
                            key={r.rotation}
                            type="button"
                            className={`scout-rot-tile${isWeak ? ' weak' : isStrong ? ' strong' : ''}`}
                            onClick={() => jumpToAttackMap({ rot: r.rotation })}
                          >
                            <div className="rot-top">
                              <b>R{r.rotation}</b>
                              {isWeak && <small className="tag-inline low">{r.pointDiff < 0 ? 'Trap' : 'Low'}</small>}
                              {isStrong && <small className="tag-inline strong">Best</small>}
                            </div>
                            <strong className={`rot-diff${r.pointDiff < 0 ? ' num-bad' : r.pointDiff > 0 ? ' num-good' : ''}`}>
                              {r.pointDiff > 0 ? `+${r.pointDiff}` : r.pointDiff}
                            </strong>
                            <span className="rot-bar" aria-hidden="true">
                              <em />
                              {r.pointDiff !== 0 && (
                                <i
                                  className={r.pointDiff < 0 ? 'neg' : 'pos'}
                                  style={{
                                    left: r.pointDiff >= 0 ? '50%' : `${50 - mag}%`,
                                    width: `${Math.max(4, mag)}%`,
                                  }}
                                />
                              )}
                            </span>
                            <dl className="rot-nums">
                              <div><dt>SO</dt><dd>{fmtPct(r.soPct)}</dd></div>
                              <div><dt>FBSO</dt><dd>{fmtPct(r.fbsoPct)}</dd></div>
                              {r.fbsoEff !== null && <div><dt>Eff</dt><dd>{fmtEff(r.fbsoEff)}</dd></div>}
                              {r.dumpPct !== null && r.dumpPct > 0 && <div className="dump"><dt>Dump</dt><dd>{r.dumpPct}%</dd></div>}
                            </dl>
                          </button>
                        )
                      })}
                    </div>
                  </section>

                  {/* 2. Who to Serve (Passers) + Staff 0-3 */}
                  <section className="panel scout-section">
                    <div className="scout-sec-head">
                      <div>
                        <h3>Who to Serve (Passers)</h3>
                        <p className="quiet">VolleyMetrics 4-pt index against team avg ({fmtIdx(active.totals.passIndex)})</p>
                      </div>
                      <button type="button" className="no-print" onClick={() => setEditingReceive(true)}>
                        {hasStaffReceive ? 'Edit 0–3 stats' : 'Add 0–3 receive stats'}
                      </button>
                    </div>
                    <div className="scout-table-wrap">
                      <table className="scout-table">
                        <thead>
                          <tr>
                            <SortHead label="Player" col="player" sort={passerSort} onSort={setPasserSort} defaultDesc={false} />
                            <SortHead label="Att" col="att" sort={passerSort} onSort={setPasserSort} num />
                            <SortHead label="Idx" col="idx" sort={passerSort} onSort={setPasserSort} title="VolleyMetrics 4-pt index" />
                            {hasStaffReceive && (
                              <SortHead label="Staff 0–3" col="staff" sort={passerSort} onSort={setPasserSort} title="Staff-charted 0–3 average" />
                            )}
                            <SortHead label="GP%" col="gp" sort={passerSort} onSort={setPasserSort} num />
                            <SortHead label="E/OP%" col="eop" sort={passerSort} onSort={setPasserSort} num />
                            <SortHead label="Spin" col="spin" sort={passerSort} onSort={setPasserSort} title="Good pass % vs jump spin" num />
                            <SortHead label="Float" col="float" sort={passerSort} onSort={setPasserSort} title="Good pass % vs jump float" num />
                          </tr>
                        </thead>
                        <tbody>
                          {sortedPassers.map((r) => {
                            const p = r.player
                            const idx = p?.reception.index ?? 2.3
                            const tone = !p ? '' : p.reception.attempts < 25 ? 'limited' : idx <= 2.1 ? 'low' : idx >= 2.48 ? 'strong' : ''
                            const st = r.staffSummary
                            const spinVal = p?.reception.jumpGoodPassPct ?? null
                            const floatVal = p?.reception.jumpFloatGoodPassPct ?? null
                            const splitGap = spinVal !== null && floatVal !== null ? spinVal - floatVal : 0
                            return (
                              <tr key={r.key}>
                                <td>
                                  <b>{r.jersey ? `#${r.jersey} ` : ''}{r.name}</b>
                                  {p && gone.has(p.id) && <Gone />}
                                  {!p && <small className="tag-inline strong">Staff</small>}
                                  {p && !gone.has(p.id) && tone === 'low' && <small className="tag-inline low">Target</small>}
                                  {p && !gone.has(p.id) && tone === 'strong' && <small className="tag-inline strong">Avoid</small>}
                                  {p && tone === 'limited' && <small className="tag-inline limited">Small n</small>}
                                  {p && heightYear(p)}
                                </td>
                                <td className="num">{p ? p.reception.attempts : '—'}</td>
                                <td>
                                  {p ? (
                                    <div className="scout-val-viz">
                                      <b>{fmtIdx(p.reception.index)}</b>
                                      <IndexMeter value={p.reception.index} teamAvg={active.totals.passIndex} tone={tone} />
                                    </div>
                                  ) : '—'}
                                </td>
                                {hasStaffReceive && (
                                  <td>
                                    {st && st.total.reps > 0 ? (
                                      <div className="scout-staff-cell">
                                        <span><b>{formatGrade(st.total.meanGrade)}</b> <small className="quiet">({st.total.reps})</small></span>
                                        <MiniGradeBar m={st.total} />
                                        {st.split && (
                                          <small className="player-now">
                                            {[st.float && `F ${formatGrade(st.float.meanGrade)}`, st.topspin && `T ${formatGrade(st.topspin.meanGrade)}`].filter(Boolean).join(' · ')}
                                          </small>
                                        )}
                                      </div>
                                    ) : '—'}
                                  </td>
                                )}
                                <td className="num">{p ? fmtPct(p.reception.goodPassPct, 0) : '—'}</td>
                                <td className={`num ${p && (p.reception.errorAndOverpassPct ?? 0) >= 14 ? 'num-bad' : ''}`}>
                                  {p ? fmtPct(p.reception.errorAndOverpassPct, 0) : '—'}
                                </td>
                                <td className={`num ${splitGap <= -8 ? 'num-bad' : ''}`}>{p ? fmtPct(spinVal, 0) : '—'}</td>
                                <td className={`num ${splitGap >= 8 ? 'num-bad' : ''}`}>{p ? fmtPct(floatVal, 0) : '—'}</td>
                              </tr>
                            )
                          })}
                        </tbody>
                      </table>
                    </div>
                    <NewPlayers players={newFor('pass', rosterChange?.fresh ?? [])} />
                  </section>

                  {/* 3. Top Hitters & Attack Routes */}
                  <section className="panel scout-section">
                    <div className="scout-sec-head">
                      <div>
                        <h3>Top Hitters &amp; Attack Routes</h3>
                        <p className="quiet">Click any column to sort · click a hitter or set call to open its heat map</p>
                      </div>
                      {active.setTypes.length > 0 && (
                        <button type="button" className="link no-print" onClick={() => setRenaming(true)}>
                          Rename set calls
                        </button>
                      )}
                    </div>
                    <div className="scout-table-wrap">
                      <table className="scout-table">
                        <thead>
                          <tr>
                            <SortHead label="Player" col="player" sort={hitterSort} onSort={setHitterSort} defaultDesc={false} />
                            <SortHead label="Role" col="role" sort={hitterSort} onSort={setHitterSort} defaultDesc={false} />
                            <SortHead label="Att" col="att" sort={hitterSort} onSort={setHitterSort} num />
                            <SortHead label="Kills" col="kills" sort={hitterSort} onSort={setHitterSort} num />
                            <SortHead label="Kill%" col="killPct" sort={hitterSort} onSort={setHitterSort} num />
                            <SortHead label="Eff" col="eff" sort={hitterSort} onSort={setHitterSort} />
                            <SortHead label="Err%" col="errPct" sort={hitterSort} onSort={setHitterSort} num />
                            <SortHead label="Blk%" col="blkPct" sort={hitterSort} onSort={setHitterSort} num />
                          </tr>
                        </thead>
                        <tbody>
                          {sortedHitters.slice(0, 8).map((p) => {
                            const shotName = findShotPlayer(p.name, attackShotPlayers)
                            const volPct = Math.round((p.attack.attempts / maxHitterAtt) * 100)
                            return (
                              <tr key={p.id}>
                                <td>
                                  {shotName ? (
                                    <button type="button" className="scout-jump" onClick={() => jumpToAttackMap({ player: shotName })}>
                                      <b>#{jersey(p)} {p.name}</b>
                                    </button>
                                  ) : (
                                    <b>#{jersey(p)} {p.name}</b>
                                  )}
                                  {gone.has(p.id) && <Gone />}
                                  {heightYear(p)}
                                </td>
                                <td><span className="scout-role-chip">{p.role.slice(0, 3)}</span></td>
                                <td className="num">
                                  <div className="scout-vol-cell">
                                    <span>{p.attack.attempts}</span>
                                    <span className="scout-vol-track" aria-hidden="true"><i style={{ width: `${volPct}%` }} /></span>
                                  </div>
                                </td>
                                <td className="num">{p.attack.kills}</td>
                                <td className="num">{fmtPct(p.attack.killPct, 1)}</td>
                                <td>
                                  <div className="scout-val-viz">
                                    <b className={(p.attack.eff ?? 0) >= 0.25 ? 'num-bad' : (p.attack.eff ?? 0) <= 0.1 ? 'num-good' : ''}>
                                      {fmtEff(p.attack.eff)}
                                    </b>
                                    <EffBar value={p.attack.eff} />
                                  </div>
                                </td>
                                <td className="num">{fmtPct(p.attack.errorPct, 0)}</td>
                                <td className="num">{fmtPct(p.attack.blockedPct, 0)}</td>
                              </tr>
                            )
                          })}
                        </tbody>
                      </table>
                    </div>
                    <NewPlayers players={newFor('hit', rosterChange?.fresh ?? [])} />
                    {active.setTypes.length > 0 && (
                      <div className="scout-routes-block">
                        <span className="scout-routes-label">Attack routes</span>
                        <div className="scout-set-pills">
                          {active.setTypes.slice(0, 6).map((s) => {
                            const share = Math.round((s.attempts / totalSetAtt) * 100)
                            return (
                              <button
                                key={s.name}
                                type="button"
                                className="scout-pill scout-pill-btn"
                                title={`Open ${nameOf(s.name)} attack heat map`}
                                onClick={() => jumpToAttackMap({ setCall: s.name })}
                              >
                                <span className="scout-pill-fill" style={{ width: `${Math.max(8, share)}%` }} aria-hidden="true" />
                                <b>{nameOf(s.name)}</b>
                                <span>{s.attempts} ({fmtEff(s.eff)})</span>
                              </button>
                            )
                          })}
                        </div>
                      </div>
                    )}
                  </section>

                  {/* 4. Opponent Servers */}
                  {serverRows.length > 0 && (
                    <section className="panel scout-section" aria-label="Opponent servers">
                      <div className="scout-sec-head">
                        <div>
                          <h3>Opponent Servers</h3>
                          <p className="quiet">Serve type, pressure, and opponent pass impact · click any server for serve heat map</p>
                        </div>
                        <button type="button" className="link no-print" onClick={() => jumpToServeMap()}>
                          Serve heat maps →
                        </button>
                      </div>
                      <div className="scout-table-wrap">
                        <table className="scout-table">
                          <thead>
                            <tr>
                              <SortHead label="Server" col="player" sort={serverSort} onSort={setServerSort} defaultDesc={false} />
                              <SortHead label="Type" col="type" sort={serverSort} onSort={setServerSort} defaultDesc={false} />
                              <SortHead label="Att" col="att" sort={serverSort} onSort={setServerSort} num />
                              <SortHead label="Ace%" col="acePct" sort={serverSort} onSort={setServerSort} num />
                              <SortHead label="Err%" col="errPct" sort={serverSort} onSort={setServerSort} num />
                              <SortHead label="Opass%" col="opassPct" sort={serverSort} onSort={setServerSort} title="Overpass %" num />
                              <SortHead label="PS%" col="psPct" sort={serverSort} onSort={setServerSort} title="Point scoring %" />
                              <SortHead label="Opp GP%" col="oppGp" sort={serverSort} onSort={setServerSort} title="Opponent good pass % against this server (lower is tougher)" num />
                            </tr>
                          </thead>
                          <tbody>
                            {sortedServers.slice(0, 12).map((s) => {
                              const isGone = (s.playerId ? gone.has(s.playerId) : false) || chart(s.player).gone
                              const num = s.playerId ? nowById.get(s.playerId)?.jersey ?? s.jersey : s.jersey
                              const isSpin = /spin/i.test(s.serveType)
                              return (
                                <tr key={s.key}>
                                  <td>
                                    {s.chartPlayer ? (
                                      <button type="button" className="scout-jump" onClick={() => jumpToServeMap(s.chartPlayer!, s.serveType)}>
                                        <b>{num ? `#${num} ` : ''}{s.player}</b>
                                      </button>
                                    ) : (
                                      <b>{num ? `#${num} ` : ''}{s.player}</b>
                                    )}
                                    {isGone && <Gone />}
                                  </td>
                                  <td>
                                    <span className={`scout-srv-tag${isSpin ? ' spin' : ''}`}>{s.serveType}</span>
                                    {s.speed && <small className="quiet"> {s.speed}</small>}
                                  </td>
                                  <td className="num">{s.attempts}</td>
                                  <td className="num"><b>{fmtPct(s.acePct, 1)}</b></td>
                                  <td className="num">{fmtPct(s.errorPct, 1)}</td>
                                  <td className="num">{fmtPct(s.overpassPct, 1)}</td>
                                  <td>
                                    <div className="scout-val-viz">
                                      <b className={(s.psPct ?? 0) >= 42 ? 'num-bad' : ''}>{fmtPct(s.psPct, 1)}</b>
                                      {s.psPct !== null && (
                                        <span className="scout-pctbar" aria-hidden="true">
                                          <i className={(s.psPct ?? 0) >= 42 ? 'danger' : ''} style={{ width: `${Math.min(100, Math.max(4, s.psPct * 1.6))}%` }} />
                                        </span>
                                      )}
                                    </div>
                                  </td>
                                  <td className={`num ${s.oppGoodPassPct !== null && s.oppGoodPassPct <= 40 ? 'num-bad' : ''}`}>
                                    <b>{fmtPct(s.oppGoodPassPct, 1)}</b>
                                  </td>
                                </tr>
                              )
                            })}
                          </tbody>
                        </table>
                      </div>
                    </section>
                  )}
                </div>

                {/* RIGHT TACTICAL RAIL (Zero Empty Squares) */}
                <aside className="scout-rail">
                  {/* 1. Live Interactive Court Preview */}
                  <section className="panel scout-section">
                    <div className="scout-sec-head">
                      <h3>Court Preview</h3>
                      <div className="segments no-print" role="group" aria-label="Preview skill">
                        <button type="button" aria-pressed={previewSkill === 'attack'} onClick={() => setPreviewSkill('attack')}>
                          Attacks
                        </button>
                        <button type="button" aria-pressed={previewSkill === 'serve'} onClick={() => setPreviewSkill('serve')}>
                          Serves
                        </button>
                      </div>
                    </div>
                    <CourtHeatmap
                      shots={previewShots}
                      title={`${active.teamCode} ${previewSkill === 'attack' ? 'Attack' : 'Serve'} Landing Map`}
                      compact
                      defaultMode="heat"
                      skill={previewSkill}
                    />
                    {previewCallout && (
                      <div className="scout-focus-box">
                        <b>{previewSkill === 'attack' ? 'Defensive focus' : 'Serve focus'}</b>
                        <p>{previewCallout}</p>
                      </div>
                    )}
                    <div className="scout-card-cta no-print">
                      <button
                        type="button"
                        onClick={() => (previewSkill === 'attack' ? jumpToAttackMap({}) : jumpToServeMap())}
                      >
                        Open full Heat Maps →
                      </button>
                    </div>
                  </section>

                  {/* 2. Unified Match Game Plan (Key Edges + Editable Bench Notes) */}
                  <section className="panel scout-section" aria-label="Match game plan">
                    <div className="scout-sec-head">
                      <h3>Match Game Plan</h3>
                      <button type="button" className="link no-print" onClick={() => void handleResetNotes()}>
                        Reset auto
                      </button>
                    </div>
                    <ul className="scout-plan-list">
                      {active.notes.map((n, i) => {
                        const formatted = noteWithOurName(n, nameOf)
                        const sep = formatted.indexOf(' — ')
                        const head = sep > 0 ? formatted.slice(0, sep) : null
                        const body = sep > 0 ? formatted.slice(sep + 3) : formatted
                        const match = head ? highlightByTitle.get(head) : undefined
                        return (
                          <li key={i} className={`scout-plan-item${match ? ` tone-${match.tone}` : ''}`}>
                            <div className="scout-plan-body">
                              {match && <span className={`badge ${match.tone}`}>{match.tag}</span>}
                              {head && <h4>{head}</h4>}
                              <p>{body}</p>
                            </div>
                            <button
                              type="button"
                              className="bare square no-print"
                              aria-label="Remove note"
                              onClick={() => void handleRemoveNote(n)}
                            >
                              <Icon name="close" size={15} />
                            </button>
                          </li>
                        )
                      })}
                    </ul>
                    <div className="scout-note-add no-print">
                      <input
                        type="text"
                        value={newNote}
                        maxLength={NOTE_LENGTH}
                        placeholder="Add a game-plan point for the bench…"
                        onChange={(e) => setNewNote(e.target.value)}
                        onKeyDown={(e) => e.key === 'Enter' && void handleAddNote()}
                      />
                      <button type="button" onClick={() => void handleAddNote()}>Add</button>
                    </div>
                  </section>

                  {/* 3. Compact Roster Check */}
                  <RosterCheck
                    key={active.id}
                    report={active}
                    change={rosterChange}
                    shared={member !== null}
                    onSave={async (roster) => {
                      await repository.saveOpponentRoster(active.id, roster)
                      reload()
                      syncNow()
                    }}
                  />

                  {/* 4. Our Saved Lineups Matchup */}
                  <section className="panel scout-section">
                    <div className="scout-sec-head">
                      <h3>Our Saved Lineups</h3>
                      <a className="link no-print" href="#/lineups">Edit</a>
                    </div>
                    {(data?.lineups.length ?? 0) === 0 ? (
                      <p className="quiet">
                        No saved lineups yet. Build a 5-1 or 6-2 on <a href="#/lineups">Lineups</a> to compare here.
                      </p>
                    ) : (
                      <ul className="scout-lineups">
                        {data!.lineups.map((lu) => (
                          <li key={lu.id}>
                            <div>
                              <b>{lu.name}</b> <span className="scout-pill">{lu.system}</span>
                            </div>
                            <p className="quiet">
                              {Object.entries(lu.spots)
                                .filter(([, pid]) => Boolean(pid))
                                .map(([spot, pid]) => `${spot}: ${playerNames.get(pid!) ?? 'Player'}`)
                                .join(' · ')}
                            </p>
                          </li>
                        ))}
                      </ul>
                    )}
                  </section>
                </aside>
              </div>
            )}

            {/* TAB 2: INTERACTIVE COURT HEAT MAPS */}
            {tab === 'heatmaps' && (
              <div className="scout-heat-layout">
                <section className="panel scout-filters">
                  <div className="scout-filter-row">
                    <div className="segments" role="group" aria-label="Skill">
                      <button type="button" aria-pressed={skill === 'attack'} onClick={() => resetFilters('attack')}>
                        Attacks
                      </button>
                      <button type="button" aria-pressed={skill === 'serve'} onClick={() => resetFilters('serve')}>
                        Serves
                      </button>
                    </div>

                    <label className="scout-select">
                      <span>{skill === 'attack' ? 'Hitter' : 'Server'}</span>
                      <select
                        value={playerFilter}
                        onChange={(e) => {
                          setPlayerFilter(e.target.value)
                          setCategory('all')
                          if (e.target.value !== 'Team') setRotation('all')
                        }}
                      >
                        {skill === 'attack' ? (
                          <option value="Team">Team Aggregate (All Sets)</option>
                        ) : (
                          <option value="all">All Servers</option>
                        )}
                        {!rosterChange && shotPlayers.map((name) => <option key={name} value={name}>{name}</option>)}
                        {rosterChange && (
                          <>
                            <optgroup label="On the team">
                              {shotPlayers.filter((name) => !chart(name).gone).map((name) => <option key={name} value={name}>{name}</option>)}
                            </optgroup>
                            {rosterChange.fresh.length > 0 && (
                              <optgroup label="New, not in this report">
                                {(skill === 'attack' ? newFor('hit', rosterChange.fresh) : rosterChange.fresh).map((p) => (
                                  <option key={`${p.jersey} ${p.name}`} disabled>{[p.name, rosterDetails(p)].filter(Boolean).join(' · ')}</option>
                                ))}
                              </optgroup>
                            )}
                            {shotPlayers.some((name) => chart(name).gone) && (
                              <optgroup label="Gone">
                                {shotPlayers.filter((name) => chart(name).gone).map((name) => <option key={name} value={name}>{name} (gone)</option>)}
                              </optgroup>
                            )}
                          </>
                        )}
                      </select>
                    </label>

                    {skill === 'attack' && playerFilter === 'Team' && (
                      <label className="scout-select">
                        <span>Rotation</span>
                        <select
                          value={String(rotation)}
                          onChange={(e) => {
                            const v = e.target.value === 'all' ? 'all' : Number(e.target.value)
                            setRotation(v)
                            setCategory('all')
                          }}
                        >
                          <option value="all">All Rotations</option>
                          {[1, 2, 3, 4, 5, 6].map((r) => (
                            <option key={r} value={r}>Rotation {r}</option>
                          ))}
                        </select>
                      </label>
                    )}

                    {skill === 'attack' && (playerFilter !== 'Team' || rotation !== 'all') && (
                      <label className="scout-select">
                        <span>Phase</span>
                        <select value={phase} onChange={(e) => setPhase(e.target.value as ShotPhase)}>
                          <option value="all">All Attacks</option>
                          <option value="fbso">First-Ball Sideout (FBSO)</option>
                          <option value="transition">Transition</option>
                        </select>
                      </label>
                    )}

                    {rotation === 'all' && categories.length > 0 && (
                      <label className="scout-select">
                        <span>{skill === 'attack' ? 'Set call' : 'Serve type'}</span>
                        <select value={category} onChange={(e) => setCategory(e.target.value)}>
                          <option value="all">All ({categories.reduce((a, [, c]) => a + c, 0)})</option>
                          {categories.map(([name, cnt]) => (
                            <option key={name} value={name}>{skill === 'attack' ? nameOf(name) : name} ({cnt})</option>
                          ))}
                        </select>
                      </label>
                    )}

                    {skill === 'attack' && (
                      <button type="button" className="link no-print" onClick={() => setRenaming(true)}>
                        Rename set calls
                      </button>
                    )}

                    <label className="scout-select">
                      <span>Outcome</span>
                      <select value={outcome} onChange={(e) => setOutcome(e.target.value as ShotOutcome | 'all')}>
                        <option value="all">All outcomes</option>
                        <option value="kill">Kills / Aces</option>
                        <option value="good">Tough / Positive</option>
                        <option value="inplay">In-Play</option>
                        <option value="error">{skill === 'attack' ? 'Errors and blocks' : 'Errors'}</option>
                      </select>
                    </label>
                  </div>
                </section>

                <div className="scout-heat-main">
                  <section className="panel scout-section">
                    {selected.now && <p className="quiet">{[`#${selected.now.jersey}`, rosterDetails(selected.now)].filter(Boolean).join(' · ')}</p>}
                    {selected.gone && <p className="quiet"><Gone /> Not on the {active.roster?.season ?? 'current'} roster.</p>}
                    <CourtHeatmap shots={filteredShots} title={mapTitle} skill={skill} />
                  </section>

                  <aside className="panel scout-section scout-zone-aside">
                    <h3>Landing Zone Breakdown</h3>
                    <p className="quiet">Share of {zoneSummary.inCourt} balls that landed in, by our six zones.</p>
                    {focusCallout && (
                      <div className="scout-focus-box">
                        <b>{skill === 'attack' ? 'Defensive focus' : 'Serve target focus'}</b>
                        <p>{focusCallout}</p>
                      </div>
                    )}
                    <ul className="scout-zone-bars">
                      {[...zoneSummary.zones]
                        .sort((a, b) => b.count - a.count)
                        .map((z) => (
                          <li key={z.zone}>
                            <div className="scout-zone-row">
                              <b>{z.zone}, {z.label.toLowerCase()}</b>
                              <span>
                                {z.pct}%{' '}
                                <small>
                                  {skill === 'serve'
                                    ? `(${z.count} · ${z.kills} A${z.good > 0 ? ` · ${z.good} tough` : ''})`
                                    : `(${z.count} · ${z.kills} K)`}
                                </small>
                              </span>
                            </div>
                            <div className="scout-bar-track">
                              <i style={{ width: `${z.pct}%` }} />
                            </div>
                          </li>
                        ))}
                    </ul>

                    {skill === 'attack' && shotPlayers.length > 0 && (
                      <div className="scout-sublist">
                        <h3>Quick-Pick Hitter</h3>
                        <div className="scout-quick-chips">
                          <button
                            type="button"
                            className={`scout-chip${playerFilter === 'Team' ? ' on' : ''}`}
                            onClick={() => { setPlayerFilter('Team'); setCategory('all') }}
                          >
                            Team
                          </button>
                          {shotPlayers.filter((n) => !chart(n).gone).slice(0, 8).map((name) => (
                            <button
                              key={name}
                              type="button"
                              className={`scout-chip${playerFilter === name ? ' on' : ''}`}
                              onClick={() => { setPlayerFilter(name); setRotation('all'); setCategory('all') }}
                            >
                              {name}
                            </button>
                          ))}
                        </div>
                      </div>
                    )}

                    {skill === 'serve' && active.serveBreakdowns.length > 0 && (
                      <div className="scout-sublist">
                        <h3>Serve Types &amp; Speeds</h3>
                        <ul>
                          {active.serveBreakdowns
                            .filter((b) => playerFilter === 'all' || b.player === playerFilter)
                            .slice(0, 8)
                            .map((b, i) => (
                              <li key={i}>
                                <button
                                  type="button"
                                  className="scout-jump"
                                  onClick={() => { setPlayerFilter(b.player); setCategory(b.serveType) }}
                                >
                                  <b>{b.player}</b>
                                </button>
                                {chart(b.player).gone && <Gone />} · {b.serveType} ({b.speed})
                                <small>
                                  {b.attempts} att · {fmtPct(b.acePct)} ace · {fmtPct(b.errorPct)} err · {fmtPct(b.psPct)} PS%
                                </small>
                              </li>
                            ))}
                        </ul>
                      </div>
                    )}
                  </aside>
                </div>
              </div>
            )}

            {/* TAB 3: FULL STATS & CONFERENCE TABLE */}
            {tab === 'tables' && (
              <div className="scout-full-stack">
                <section className="panel scout-section">
                  <div className="scout-sec-head">
                    <div>
                      <h3>Full Roster Attacking &amp; Serving</h3>
                      {rosterChange && <p className="quiet">New players have no numbers in this report. Players who are gone sit at the bottom by default.</p>}
                    </div>
                    <div className="scout-full-tools">
                      <div className="segments" role="group" aria-label="Columns">
                        {([
                          ['all', 'All'],
                          ['attack', 'Attacking'],
                          ['serve', 'Serving'],
                        ] as const).map(([v, label]) => (
                          <button key={v} type="button" aria-pressed={fullView === v} onClick={() => setFullView(v)}>
                            {label}
                          </button>
                        ))}
                      </div>
                      {fullSort && <button type="button" className="link" onClick={() => setFullSort(null)}>Reset order</button>}
                    </div>
                  </div>
                  <div className="scout-table-wrap">
                    <table className="scout-table">
                      <thead>
                        <tr>
                          <SortHead label="Player" col="player" sort={fullSort} onSort={setFullSort} defaultDesc={false} />
                          {rosterChange && (
                            <>
                              <SortHead label="Height" col="height" sort={fullSort} onSort={setFullSort} defaultDesc={false} />
                              <SortHead label="Year" col="year" sort={fullSort} onSort={setFullSort} defaultDesc={false} />
                            </>
                          )}
                          <SortHead label="Role" col="role" sort={fullSort} onSort={setFullSort} defaultDesc={false} />
                          <SortHead label="Sets" col="sets" sort={fullSort} onSort={setFullSort} num />
                          {fullView !== 'serve' && (
                            <>
                              <SortHead label="Att" col="att" sort={fullSort} onSort={setFullSort} num />
                              <SortHead label="Kills" col="kills" sort={fullSort} onSort={setFullSort} num />
                              <SortHead label="Kill%" col="killPct" sort={fullSort} onSort={setFullSort} num />
                              <SortHead label="Eff" col="eff" sort={fullSort} onSort={setFullSort} num />
                              <SortHead label="FB Eff" col="fbEff" sort={fullSort} onSort={setFullSort} num />
                              <SortHead label="Tr Eff" col="trEff" sort={fullSort} onSort={setFullSort} num />
                              <SortHead label="Err%" col="errPct" sort={fullSort} onSort={setFullSort} num />
                              <SortHead label="Blk%" col="blkPct" sort={fullSort} onSort={setFullSort} num />
                            </>
                          )}
                          {fullView !== 'attack' && (
                            <>
                              <SortHead label="Srv Att" col="srvAtt" sort={fullSort} onSort={setFullSort} num />
                              <SortHead label="Aces" col="aces" sort={fullSort} onSort={setFullSort} num />
                              <SortHead label="Ace%" col="acePct" sort={fullSort} onSort={setFullSort} num />
                              <SortHead label="Srv Err%" col="srvErrPct" sort={fullSort} onSort={setFullSort} num />
                              <SortHead label="PS%" col="psPct" sort={fullSort} onSort={setFullSort} num />
                              <SortHead label="Opp GP%" col="oppGp" sort={fullSort} onSort={setFullSort} num />
                            </>
                          )}
                        </tr>
                      </thead>
                      <tbody>
                        {sortedFullPlayers ? (
                          <>
                            {sortedFullPlayers.map(statRow)}
                            {rosterChange?.fresh.map((p) => (
                              <tr key={`${p.jersey} ${p.name}`}>
                                <td><b>#{p.jersey} {p.name}</b><small className="tag-inline strong">New</small></td>
                                <td>{p.height || '—'}</td>
                                <td>{p.year || '—'}</td>
                                <td><small>{p.position || '—'}</small></td>
                                {Array.from({ length: fullEmptyCols }, (_, i) => <td key={i} className="num">—</td>)}
                              </tr>
                            ))}
                          </>
                        ) : (
                          <>
                            {active.players.filter((p) => !gone.has(p.id)).map(statRow)}
                            {rosterChange?.fresh.map((p) => (
                              <tr key={`${p.jersey} ${p.name}`}>
                                <td><b>#{p.jersey} {p.name}</b><small className="tag-inline strong">New</small></td>
                                <td>{p.height || '—'}</td>
                                <td>{p.year || '—'}</td>
                                <td><small>{p.position || '—'}</small></td>
                                {Array.from({ length: fullEmptyCols }, (_, i) => <td key={i} className="num">—</td>)}
                              </tr>
                            ))}
                            {active.players.filter((p) => gone.has(p.id)).map(statRow)}
                          </>
                        )}
                      </tbody>
                    </table>
                  </div>
                </section>

                {active.conference.length > 0 && (
                  <section className="panel scout-section">
                    <h3>Conference Comparison</h3>
                    <div className="scout-table-wrap">
                      <table className="scout-table">
                        <thead>
                          <tr>
                            <th>Team</th>
                            <th className="num">Kill%</th>
                            <th className="num">Eff</th>
                            <th className="num">FB Eff</th>
                            <th className="num">Tr Eff</th>
                            <th className="num">Blk%</th>
                            <th className="num">Pass Idx</th>
                            <th className="num">Spin GP%</th>
                            <th className="num">Float GP%</th>
                            <th className="num">FBSO%</th>
                          </tr>
                        </thead>
                        <tbody>
                          {active.conference.map((c) => (
                            <tr
                              key={c.team}
                              className={c.team.toLowerCase() === active.teamCode.toLowerCase() ? 'row-focus' : ''}
                            >
                              <td><b>{c.team}</b></td>
                              <td className="num">{fmtPct(c.killPct, 1)}</td>
                              <td className="num"><b>{fmtEff(c.eff)}</b></td>
                              <td className="num">{fmtEff(c.fbEff)}</td>
                              <td className="num">{fmtEff(c.transEff)}</td>
                              <td className="num">{fmtPct(c.blockedPct, 1)}</td>
                              <td className="num">{fmtIdx(c.passIndex)}</td>
                              <td className="num">{fmtPct(c.jumpGpPct, 1)}</td>
                              <td className="num">{fmtPct(c.jumpFloatGpPct, 1)}</td>
                              <td className="num">{fmtPct(c.fbsoPct, 1)}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </section>
                )}
              </div>
            )}
          </div>
        )
      )}
    </Page>
  )
}
