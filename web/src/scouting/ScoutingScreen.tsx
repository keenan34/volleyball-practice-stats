import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Icon } from '../app/Icon'
import { message, useLoad } from '../app/hooks'
import { Confirm, Page } from '../app/ui'
import { TEAM_DATA_EVENT, useTeam } from '../cloud/session'
import type { DexiePracticeRepository } from '../storage/dexieRepository'
import { CourtHeatmap } from './CourtHeatmap'
import {
  buildHighlights,
  computeZoneSummary,
  defaultCoachNotes,
  fmtEff,
  fmtIdx,
  fmtPct,
  primaryHitters,
  primaryPassers,
  rotationRank,
} from './insights'
import { parseVolleyMetricsPdf } from './pdfParser'
import { compareRoster, newFor, onRoster, rosterDetails } from './opponentRoster'
import { RosterCheck } from './RosterCheck'
import { RenameSets } from './RenameSets'
import { noteWithOurName, setCalls } from './setNames'
import { NOTE_LENGTH } from './sharing'
import type { OpponentPlayer, ScoutedPlayer, ScoutingReport, ShotOutcome, ShotPhase, ShotSkill } from './types'

type SubTab = 'scout' | 'heatmaps' | 'tables'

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
  const [busy, setBusy] = useState(false)
  const [uploadErr, setUploadErr] = useState<string | null>(null)
  const [newNote, setNewNote] = useState('')
  const [removing, setRemoving] = useState(false)
  const [renaming, setRenaming] = useState(false)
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

  // Keeps the same college on screen when another one arrives.
  useEffect(() => {
    if (active && selectedId === null) setSelectedId(active.id)
  }, [active, selectedId])

  /** Saves on this device, shows it, and sends it to the team. */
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

  // Filter options derived from active report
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
      // Attack filters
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
        // Avoid double-counting: when "All players", use individual player All Attacks
        if (s.player === 'Team' || s.phase !== phase) return false
      }
      if (category !== 'all' && s.category !== category) return false
      return true
    })
  }, [active, skill, playerFilter, phase, category, rotation, outcome])

  const teamAttackPreviewShots = useMemo(
    () => (active ? active.shots.filter((s) => s.skill === 'attack' && s.player === 'Team' && s.rotation === null) : []),
    [active],
  )

  const rosterChange = useMemo(() => (active?.roster ? compareRoster(active.players, active.roster) : null), [active])
  const gone = useMemo(() => new Set(rosterChange?.gone.map((p) => p.id)), [rosterChange])
  const nowById = useMemo(() => new Map(rosterChange?.back.map((b) => [b.player.id, b.now])), [rosterChange])
  const jersey = (p: ScoutedPlayer) => nowById.get(p.id)?.jersey ?? p.jersey
  /** Height and year under a name, once the roster is known. */
  const heightYear = (p: ScoutedPlayer) => {
    const now = nowById.get(p.id)
    const text = now && [now.height, now.year, now.jersey !== p.jersey && `was #${p.jersey}`].filter(Boolean).join(' · ')
    return text ? <small className="player-now">{text}</small> : null
  }
  const chart = (name: string) => (rosterChange ? onRoster(name, rosterChange) : { now: null, gone: false })
  const selected = chart(playerFilter)
  /** One player's line in Full Stats. */
  const statRow = (p: ScoutedPlayer) => (
    <tr key={p.id}>
      <td><b>#{jersey(p)} {nowById.get(p.id)?.name ?? p.name}</b>{gone.has(p.id) && <Gone />}</td>
      {rosterChange && <><td>{nowById.get(p.id)?.height || '—'}</td><td>{nowById.get(p.id)?.year || '—'}</td></>}
      <td><small>{p.role}</small></td>
      <td>{p.setsPlayed}</td>
      <td>{p.attack.attempts}</td>
      <td>{p.attack.kills}</td>
      <td><b>{fmtEff(p.attack.eff)}</b></td>
      <td>{fmtEff(p.attack.fbEff)}</td>
      <td>{fmtEff(p.attack.transEff)}</td>
      <td>{p.serve.attempts}</td>
      <td>{p.serve.aces}</td>
      <td>{fmtPct(p.serve.errorPct, 1)}</td>
      <td>{fmtPct(p.serve.pointScoringPct, 1)}</td>
    </tr>
  )
  const highlights = useMemo(() => (active ? buildHighlights(active) : []), [active])
  const rotExtreme = useMemo(() => (active ? rotationRank(active.rotations) : { weakest: null, strongest: null }), [active])
  const hitters = useMemo(() => (active ? primaryHitters(active.players) : []), [active])
  const passers = useMemo(() => (active ? primaryPassers(active.players) : []), [active])
  const zoneSummary = useMemo(() => computeZoneSummary(filteredShots), [filteredShots])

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
      sub={`Import a VolleyMetrics Full Tactical PDF for a 1-page scout and heat maps. ${member ? 'All staff see it on every device.' : 'It stays on this device and is not in backups.'}`}
      actions={
        <div className="scout-head-actions">
          <input
            ref={fileInput}
            type="file"
            accept=".pdf,application/pdf"
            className="sr"
            onChange={(e) => void handleFile(e.target.files?.[0])}
          />
          <button
            type="button"
            className="primary"
            disabled={busy}
            onClick={() => fileInput.current?.click()}
          >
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
        <Confirm title={`Remove ${active.teamName}?`} action="Remove" onCancel={() => setRemoving(false)}
          onConfirm={() => { setRemoving(false); void handleDelete(active.id) }}>
          <p>This deletes the report and its bench notes {member ? 'for all staff, on every device' : 'from this device'}. You can import the PDF again, but not the notes.</p>
        </Confirm>
      )}
      {renaming && (
        <RenameSets calls={calls} names={ourNames} shared={member !== null} onClose={() => setRenaming(false)}
          onSave={async (changes) => {
            await repository.renameSets(changes)
            reload()
            syncNow()
          }} />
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
              In VolleyMetrics, go to <b>Reports → Full Tactical Report</b> for an opponent and download the PDF.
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
            {/* Opponent selector & view switcher */}
            <div className="scout-toolbar no-print">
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
                    }}
                  >
                    <b>{r.teamCode}</b>
                    <span>{r.teamName.replace(/\s*Men[’']s$/i, '')}</span>
                  </button>
                ))}
              </div>
              <div className="segments" role="group" aria-label="Scouting view">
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
            </div>

            {/* Opponent Hero KPI Strip */}
            <section className="panel scout-hero">
              <div className="scout-hero-title">
                <div>
                  <span className="scout-code-pill">{active.teamCode}</span>
                  <h2>{active.teamName}</h2>
                  <p className="quiet">
                    {active.matchCount} matches ({active.totals.setsPlayed} sets)
                    {recordText && ` · ${recordText}`}
                    {confRank && ` · #${confRank.rank} of ${confRank.total} conf. hitting eff`}
                  </p>
                </div>
                {canManage && <button
                  type="button"
                  className="bare no-print"
                  onClick={() => setRemoving(true)}
                >
                  Remove
                </button>}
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
                  <dt>Pass Index (4-pt)</dt>
                  <dd>{fmtIdx(active.totals.passIndex)}</dd>
                  <small>{fmtPct(active.totals.goodPassPct, 1)} GP · {fmtPct(active.totals.errorAndOverpassPct, 1)} E/OP</small>
                </div>
                <div>
                  <dt>Jump vs Float GP%</dt>
                  <dd>{fmtPct(active.totals.jumpGoodPassPct, 1)} / {fmtPct(active.totals.jumpFloatGoodPassPct, 1)}</dd>
                  <small>Spin vs. Jump Float</small>
                </div>
                <div>
                  <dt>Serve Pressure</dt>
                  <dd>{fmtPct(active.totals.pointScoringPct, 1)} PS%</dd>
                  <small>{active.totals.aces} aces · {fmtPct(active.totals.serveErrorPct, 1)} err</small>
                </div>
              </dl>
            </section>

            {/* TAB 1: 1-PAGE OPPONENT SCOUTING REPORT */}
            {tab === 'scout' && (
              <div className="scout-grid">
                {/* Key Auto-Detected Scouting Takeaways */}
                <section className="panel scout-section span-2">
                  <div className="scout-sec-head">
                    <h3>Match Game Plan — Key Edges</h3>
                    <span className="quiet">Evidence-backed from {active.matchCount} VolleyMetrics matches</span>
                  </div>
                  <div className="scout-highlights">
                    {highlights.map((h, i) => (
                      <article key={i} className={`scout-highlight ${h.tone}`}>
                        <span className={`badge ${h.tone}`}>{h.tag}</span>
                        <h4>{h.title}</h4>
                        <p>{noteWithOurName(h.detail, nameOf)}</p>
                      </article>
                    ))}
                  </div>
                </section>

                <RosterCheck key={active.id} report={active} change={rosterChange} shared={member !== null}
                  onSave={async (roster) => {
                    await repository.saveOpponentRoster(active.id, roster)
                    reload()
                    syncNow()
                  }} />

                {/* Rotation Breakdown */}
                <section className="panel scout-section">
                  <div className="scout-sec-head">
                    <h3>Weakest &amp; Strongest Rotations</h3>
                    {rotExtreme.weakest && (
                      <span className="badge low">{rotExtreme.weakest.pointDiff < 0 ? 'Target' : 'Lowest:'} R{rotExtreme.weakest.rotation}</span>
                    )}
                  </div>
                  <div className="scout-table-wrap">
                    <table className="scout-table">
                      <thead>
                        <tr>
                          <th>Rot</th>
                          <th>FBSO%</th>
                          <th>SO%</th>
                          <th>FBSO Eff</th>
                          <th>Dump%</th>
                          <th>Pt Diff</th>
                        </tr>
                      </thead>
                      <tbody>
                        {active.rotations.map((r) => {
                          const isWeak = rotExtreme.weakest?.rotation === r.rotation
                          const isStrong = rotExtreme.strongest?.rotation === r.rotation
                          return (
                            <tr key={r.rotation} className={isWeak ? 'row-weak' : isStrong ? 'row-strong' : ''}>
                              <td>
                                <b>R{r.rotation}</b>
                                {isWeak && <small className="tag-inline low">{r.pointDiff < 0 ? 'Trap' : 'Lowest'}</small>}
                                {isStrong && <small className="tag-inline strong">Best</small>}
                              </td>
                              <td>{fmtPct(r.fbsoPct)}</td>
                              <td>{fmtPct(r.soPct)}</td>
                              <td>{fmtEff(r.fbsoEff)}</td>
                              <td>{r.dumpPct !== null ? `${r.dumpPct}%` : '—'}</td>
                              <td className={r.pointDiff < -15 ? 'num-bad' : r.pointDiff > 5 ? 'num-good' : ''}>
                                <b>{r.pointDiff > 0 ? `+${r.pointDiff}` : r.pointDiff}</b>
                              </td>
                            </tr>
                          )
                        })}
                      </tbody>
                    </table>
                  </div>
                </section>

                {/* Serve Targets (Reception Breakdown) */}
                <section className="panel scout-section">
                  <div className="scout-sec-head">
                    <h3>Who to Serve (Passers)</h3>
                    <span className="quiet">Sorted by reception volume</span>
                  </div>
                  <div className="scout-table-wrap">
                    <table className="scout-table">
                      <thead>
                        <tr>
                          <th>Player</th>
                          <th>Att</th>
                          <th>Idx</th>
                          <th>GP%</th>
                          <th>E/OP%</th>
                          <th>Spin / Float</th>
                        </tr>
                      </thead>
                      <tbody>
                        {passers.map((p) => {
                          const idx = p.reception.index ?? 2.3
                          const tone = p.reception.attempts < 25 ? 'limited' : idx <= 2.1 ? 'low' : idx >= 2.48 ? 'strong' : ''
                          return (
                            <tr key={p.id}>
                              <td>
                                <b>#{jersey(p)} {p.name}</b>
                                {gone.has(p.id) && <Gone />}
                                {!gone.has(p.id) && tone === 'low' && <small className="tag-inline low">Target</small>}
                                {!gone.has(p.id) && tone === 'strong' && <small className="tag-inline strong">Avoid</small>}
                                {tone === 'limited' && <small className="tag-inline limited">Small n</small>}
                                {heightYear(p)}
                              </td>
                              <td>{p.reception.attempts}</td>
                              <td><b>{fmtIdx(p.reception.index)}</b></td>
                              <td>{fmtPct(p.reception.goodPassPct, 0)}</td>
                              <td>{fmtPct(p.reception.errorAndOverpassPct, 0)}</td>
                              <td>{fmtPct(p.reception.jumpGoodPassPct, 0)} / {fmtPct(p.reception.jumpFloatGoodPassPct, 0)}</td>
                            </tr>
                          )
                        })}
                      </tbody>
                    </table>
                  </div>
                  <NewPlayers players={newFor('pass', rosterChange?.fresh ?? [])} />
                </section>

                {/* Top Hitters & Set Tendencies */}
                <section className="panel scout-section">
                  <div className="scout-sec-head">
                    <h3>Top Hitters &amp; Blocking Priorities</h3>
                    <span className="quiet">Click any hitter in Heat Maps for shot chart</span>
                  </div>
                  <div className="scout-table-wrap">
                    <table className="scout-table">
                      <thead>
                        <tr>
                          <th>Player</th>
                          <th>Role</th>
                          <th>Att</th>
                          <th>Kill%</th>
                          <th>Eff</th>
                          <th>Err / Blk</th>
                        </tr>
                      </thead>
                      <tbody>
                        {hitters.slice(0, 8).map((p) => (
                          <tr key={p.id}>
                            <td><b>#{jersey(p)} {p.name}</b>{gone.has(p.id) && <Gone />}{heightYear(p)}</td>
                            <td><small>{p.role.slice(0, 3)}</small></td>
                            <td>{p.attack.attempts}</td>
                            <td>{fmtPct(p.attack.killPct, 1)}</td>
                            <td className={(p.attack.eff ?? 0) >= 0.25 ? 'num-bad' : (p.attack.eff ?? 0) <= 0.1 ? 'num-good' : ''}>
                              <b>{fmtEff(p.attack.eff)}</b>
                            </td>
                            <td>{fmtPct(p.attack.errorPct, 0)} / {fmtPct(p.attack.blockedPct, 0)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  <NewPlayers players={newFor('hit', rosterChange?.fresh ?? [])} />
                  {active.setTypes.length > 0 && (
                    <div className="scout-set-pills">
                      <span className="quiet">Set calls:</span>
                      {active.setTypes.slice(0, 6).map((s) => (
                        <span key={s.name} className="scout-pill">
                          <b>{nameOf(s.name)}</b> {s.attempts} ({fmtEff(s.eff)})
                        </span>
                      ))}
                      <button type="button" className="link no-print" onClick={() => setRenaming(true)}>Rename set calls</button>
                    </div>
                  )}
                </section>

                {/* Mini Court Heat Map Preview */}
                <section className="panel scout-section">
                  <CourtHeatmap
                    shots={teamAttackPreviewShots}
                    title={`${active.teamCode} Attack Landing Heat Map`}
                    compact
                    defaultMode="heat"
                  />
                  <div className="scout-card-cta no-print">
                    <button type="button" onClick={() => setTab('heatmaps')}>
                      Open full interactive Heat Maps →
                    </button>
                  </div>
                </section>

                {/* Saved LFC Lineups Matchup */}
                <section className="panel scout-section">
                  <div className="scout-sec-head">
                    <h3>Our Saved Lineups (Matchup)</h3>
                    <a className="link no-print" href="#/lineups">Edit lineups</a>
                  </div>
                  {(data?.lineups.length ?? 0) === 0 ? (
                    <p className="quiet">
                      No saved LFC lineups yet. Save a 5-1 or 6-2 lineup on the <a href="#/lineups">Lineups</a> tab to compare matchups here.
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

                {/* Editable Coach Game Plan Notes */}
                <section className="panel scout-section">
                  <div className="scout-sec-head">
                    <h3>Coach Bench Notes</h3>
                    <button type="button" className="link no-print" onClick={() => void handleResetNotes()}>
                      Reset to auto bullets
                    </button>
                  </div>
                  <ul className="scout-notes-list">
                    {active.notes.map((n, i) => (
                      <li key={i}>
                        <span>{noteWithOurName(n, nameOf)}</span>
                        <button
                          type="button"
                          className="bare square no-print"
                          aria-label="Remove note"
                          onClick={() => void handleRemoveNote(n)}
                        >
                          <Icon name="close" size={16} />
                        </button>
                      </li>
                    ))}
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

                    {skill === 'attack' && <button type="button" className="link no-print" onClick={() => setRenaming(true)}>Rename set calls</button>}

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
                    <CourtHeatmap shots={filteredShots} title={mapTitle} />
                  </section>

                  <aside className="panel scout-section scout-zone-aside">
                    <h3>Landing Zone Breakdown</h3>
                    <p className="quiet">Share of {zoneSummary.inCourt} balls that landed in, by our six zones.</p>
                    <ul className="scout-zone-bars">
                      {[...zoneSummary.zones]
                        .sort((a, b) => b.count - a.count)
                        .map((z) => (
                          <li key={z.zone}>
                            <div className="scout-zone-row">
                              <b>{z.zone}, {z.label.toLowerCase()}</b>
                              <span>{z.pct}% <small>({z.count} · {z.kills} K)</small></span>
                            </div>
                            <div className="scout-bar-track">
                              <i style={{ width: `${z.pct}%` }} />
                            </div>
                          </li>
                        ))}
                    </ul>

                    {skill === 'serve' && active.serveBreakdowns.length > 0 && (
                      <div className="scout-sublist">
                        <h3>Serve Types &amp; Speeds</h3>
                        <ul>
                          {active.serveBreakdowns
                            .filter((b) => playerFilter === 'all' || b.player === playerFilter)
                            .slice(0, 8)
                            .map((b, i) => (
                              <li key={i}>
                                <b>{b.player}</b>{chart(b.player).gone && <Gone />} · {b.serveType} ({b.speed})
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
              <div className="scout-grid">
                <section className="panel scout-section span-2">
                  <h3>Full Roster Attacking &amp; Serving</h3>
                  {rosterChange && <p className="quiet">New players have no numbers in this report. Players who are gone are at the bottom.</p>}
                  <div className="scout-table-wrap">
                    <table className="scout-table">
                      <thead>
                        <tr>
                          <th>Player</th>
                          {rosterChange && <><th>Height</th><th>Year</th></>}
                          <th>Role</th>
                          <th>Sets</th>
                          <th>Att</th>
                          <th>Kills</th>
                          <th>Eff</th>
                          <th>FB Eff</th>
                          <th>Tr Eff</th>
                          <th>Srv Att</th>
                          <th>Aces</th>
                          <th>Srv Err%</th>
                          <th>PS%</th>
                        </tr>
                      </thead>
                      <tbody>
                        {active.players.filter((p) => !gone.has(p.id)).map(statRow)}
                        {rosterChange?.fresh.map((p) => (
                          <tr key={`${p.jersey} ${p.name}`}>
                            <td><b>#{p.jersey} {p.name}</b><small className="tag-inline strong">New</small></td>
                            <td>{p.height || '—'}</td>
                            <td>{p.year || '—'}</td>
                            <td><small>{p.position || '—'}</small></td>
                            {Array.from({ length: 10 }, (_, i) => <td key={i}>—</td>)}
                          </tr>
                        ))}
                        {active.players.filter((p) => gone.has(p.id)).map(statRow)}
                      </tbody>
                    </table>
                  </div>
                </section>

                {active.conference.length > 0 && (
                  <section className="panel scout-section span-2">
                    <h3>Conference Comparison</h3>
                    <div className="scout-table-wrap">
                      <table className="scout-table">
                        <thead>
                          <tr>
                            <th>Team</th>
                            <th>Kill%</th>
                            <th>Eff</th>
                            <th>FB Eff</th>
                            <th>Tr Eff</th>
                            <th>Blk%</th>
                            <th>Pass Idx</th>
                            <th>Spin GP%</th>
                            <th>Float GP%</th>
                            <th>FBSO%</th>
                          </tr>
                        </thead>
                        <tbody>
                          {active.conference.map((c) => (
                            <tr
                              key={c.team}
                              className={c.team.toLowerCase() === active.teamCode.toLowerCase() ? 'row-focus' : ''}
                            >
                              <td><b>{c.team}</b></td>
                              <td>{fmtPct(c.killPct, 1)}</td>
                              <td><b>{fmtEff(c.eff)}</b></td>
                              <td>{fmtEff(c.fbEff)}</td>
                              <td>{fmtEff(c.transEff)}</td>
                              <td>{fmtPct(c.blockedPct, 1)}</td>
                              <td>{fmtIdx(c.passIndex)}</td>
                              <td>{fmtPct(c.jumpGpPct, 1)}</td>
                              <td>{fmtPct(c.jumpFloatGpPct, 1)}</td>
                              <td>{fmtPct(c.fbsoPct, 1)}</td>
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
