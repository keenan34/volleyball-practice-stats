import { useMemo, useState, type CSSProperties } from 'react'
import { message } from '../app/hooks'
import { Icon } from '../app/Icon'
import { move } from '../app/motion'
import { Confirm, Face, Note, Page, Sheet, type Said } from '../app/ui'
import { Segments } from '../reports/Court'
import { buildReport } from '../reports/reportModel'
import { formatEfficiency } from '../reports/stats'
import { useReport } from '../reports/useReport'
import { formatGrade } from '../scoring/scoring'
import { LINEUP_NAME_LENGTH } from '../storage/lineupRules'
import type { LineupSystem, PracticeRepository, SavedLineup, Spot, Spots } from '../storage/types'
import { AvailabilitySheet, StatusTag } from './AvailabilitySheet'
import {
  assumed, balanced, buildLineupModel, choicesFor, GOALS, missingSpots, outOf100, place, replacements, scoreLineup, searchLineups, unavailable, type Candidate, type Goal, type Scores,
} from './lineupModel'
import { isOptional, onCourt, SPOTS, spotsOf } from './rotation'

interface Draft { id: string | null; name: string; system: LineupSystem; spots: Spots; rotation: number; before: Spots | null }
const BLANK: Draft = { id: null, name: '', system: '5-1', spots: {}, rotation: 0, before: null }
/** Kept while the app is open, so looking at a player does not lose the lineup. */
let kept: { draft: Draft; limited: boolean } = { draft: BLANK, limited: false }

const surname = (name: string) => name.split(' ').at(-1) ?? name
const FORMAT = { serving: formatEfficiency, hitting: formatEfficiency, float: formatGrade, topspin: formatGrade }
const show = (kind: keyof typeof FORMAT, v: number | null) => (v === null ? '–' : FORMAT[kind](v))

const EVIDENCE = { missing: 'No data', limited: 'Few', qualified: '' }
/** The recorded number, marked when it is thin. Lineup scores use the steadied one. */
const Figure = ({ c, skill, label }: { c: Candidate; skill: 'serving' | 'attacking' | 'float' | 'topspin'; label: string }) => {
  const { text, evidence } = c.player.metrics[skill]
  return <span>{label} <b>{evidence === 'missing' ? EVIDENCE.missing : text}</b>{evidence === 'limited' && <em> {EVIDENCE.limited}</em>}</span>
}
const Figures = ({ c, spot }: { c: Candidate; spot: Spot }) => {
  const { role } = SPOTS[spot]
  return (
    <small className="figures">
      {(role === 'OH' || role === 'L') && <><Figure c={c} skill="float" label="Float" /><Figure c={c} skill="topspin" label="Topspin" /></>}
      {role !== 'L' && role !== 'S' && <Figure c={c} skill="attacking" label="Attack" />}
      {role !== 'L' && <Figure c={c} skill="serving" label="Serve" />}
    </small>
  )
}

type Open = { kind: 'pick'; spot: Spot } | { kind: 'save' | 'status' | 'delete' } | null

export function LineupScreen({ repository }: { repository: PracticeRepository }) {
  const { filter, report, error, reload } = useReport(repository, 'view=players')
  const [state, setState] = useState(kept)
  const [open, setOpen] = useState<Open>(null)
  const [note, setNote] = useState<Said>(null)
  const { draft, limited } = state
  // Changes build on the latest lineup, not the one on screen, so a quick second tap is not lost.
  const update = (next: Partial<typeof kept>) => { kept = { ...kept, ...next }; setState(kept) }
  const edit = (patch: Partial<Draft>) => update({ draft: { ...kept.draft, ...patch } })
  const model = useMemo(() => report && buildLineupModel(buildReport(report, filter), new Map(report.availability.map((a) => [a.id, a.status]))), [report, filter])
  const search = useMemo(() => model && searchLineups(model, draft.system, limited), [model, draft.system, limited])
  if (!report || !model || !search) {
    return <Page title="Lineups">{error ? <p className="alert" role="alert">{error}</p> : <div className="panel loading" role="status">Adding up stats…</div>}</Page>
  }

  const { system, spots, rotation } = draft
  const who = (spot: Spot) => model.candidates.get(spots[spot] ?? '')
  const name = (spot: Spot) => who(spot)?.player.name ?? SPOTS[spot].label
  const scores = scoreLineup(model, system, spots)
  const before = draft.before && scoreLineup(model, system, draft.before)
  const missing = missingSpots(system, spots)
  const gone = unavailable(model, system, spots)
  const standIns = assumed(model, system, spots)
  /** Marks a rotation's number when someone in it has few reps or none. */
  const thin = (list: Spot[], skill: 'serving' | 'attacking') => {
    const all = list.map((s) => who(s)?.ratings[skill].evidence)
    const mark = all.includes('missing') ? EVIDENCE.missing : all.includes('limited') ? EVIDENCE.limited : null
    return mark && <i>{list.length > 1 && mark === EVIDENCE.missing ? 'Some no data' : mark}</i>
  }
  const court = onCourt(system, spots, rotation)
  const waiting = spotsOf(system).filter((s) => !court.some((c) => c.spot === s))
  const saved = report.lineups.find((l) => l.id === draft.id)
  const changed = !saved || saved.system !== system || JSON.stringify(Object.entries(saved.spots).sort()) !== JSON.stringify(Object.entries(spots).sort())

  const put = (spot: Spot, id: string | null) => move(() => { edit({ spots: place(spots, spot, id), before: missing.length === 0 ? spots : null }); setOpen(null) })
  const suggest = (goal: Goal) => search.best && move(() => { setNote(null); edit({ spots: search.best![goal], before: missing.length === 0 ? spots : null }) })
  const turn = (by: number) => move(() => edit({ rotation: (kept.draft.rotation + by + 6) % 6 }))
  const start = (l: SavedLineup | null) => move(() => { setNote(null); update({ draft: l ? { id: l.id, name: l.name, system: l.system, spots: l.spots, rotation: 0, before: null } : BLANK }) })
  const attempt = async (run: () => Promise<string>) => {
    try {
      setNote({ text: await run() })
      reload()
    } catch (e) {
      setNote({ text: message(e), bad: true })
    }
    setOpen(null)
  }
  const save = (asNew: boolean, title: string) => attempt(async () => {
    const done = await repository.saveLineup({ id: asNew || !draft.id ? crypto.randomUUID() : draft.id, name: title, system, spots })
    edit({ id: done.id, name: done.name })
    return `Saved ${done.name}.`
  })

  const token = (spot: Spot, detail?: string) => {
    const c = who(spot)
    const lost = gone.includes(spot)
    return (
      <button className={`spot${c ? '' : ' empty'}${lost ? ' lost' : ''}`} onClick={() => setOpen({ kind: 'pick', spot })} aria-haspopup="dialog"
        aria-label={`${SPOTS[spot].label}: ${c ? c.player.name : lost ? 'no longer on the roster' : isOptional(system, spot) ? 'empty, optional' : 'empty'}${detail ? `, ${detail}` : ''}${c?.status ? `, ${c.status}` : ''}`}
        style={{ viewTransitionName: `spot-${spot}` } as CSSProperties}>
        {c ? <Face photo={c.player.photo} number={c.player.jersey} label={c.player.name} /> : <span className="face plate" aria-hidden="true"><Icon name="plus" size={16} /></span>}
        <span><b>{c ? surname(c.player.name) : lost ? 'Not on roster' : 'Add'}</b><small>{SPOTS[spot].label}</small>{detail && <small>{detail}</small>}<StatusTag status={c?.status} /></span>
      </button>
    )
  }
  const picking = open?.kind === 'pick' ? open.spot : null

  return (
    <Page title="Lineups" actions={(
      <>
        <button onClick={() => setOpen({ kind: 'status' })}>Who can play{report.availability.length > 0 && <span className="count-tag">{report.availability.length}</span>}</button>
        <button onClick={() => start(null)}><Icon name="plus" />New</button>
        <button className="dark" disabled={Object.keys(spots).length === 0} onClick={() => setOpen({ kind: 'save' })}>Save</button>
      </>
    )}>
      <Note note={note} />
      {report.lineups.length > 0 && (
        <nav className="saved-lineups" aria-label="Saved lineups">
          {report.lineups.map((l) => {
            const hurt = unavailable(model, l.system, l.spots).length
            return <button key={l.id} aria-pressed={l.id === draft.id} onClick={() => start(l)}>{l.name}{hurt > 0 && <span className="status-tag out">{hurt} out</span>}</button>
          })}
        </nav>
      )}
      <section className="panel lineup-tools" aria-label="Build a lineup">
        <Segments label="System" value={system} onChange={(v) => edit({ system: v, before: null })} options={[{ value: '5-1', label: '5-1' }, { value: '6-2', label: '6-2' }]} />
        <div className="suggest" role="group" aria-label="Suggest a lineup">
          <span>Suggest best</span>
          {GOALS.map(({ goal, label }) => <button key={goal} disabled={!search.best} onClick={() => suggest(goal)}>{label}</button>)}
        </div>
        <label className="check"><input type="checkbox" checked={limited} onChange={(e) => update({ limited: e.target.checked })} />Include limited</label>
        {search.problem && <p className="quiet problem">{search.problem} <a href="#/roster">Check positions on the Roster</a></p>}
      </section>

      {gone.length > 0 && (
        <section className="panel card replace" aria-label="Replacements needed">
          <h2>{gone.length === 1 ? 'One player cannot play' : `${gone.length} players cannot play`}</h2>
          {gone.map((spot) => {
            const options = replacements(model, system, spots, spot, search.range)
            return (
              <div key={spot}>
                <p><b>{who(spot)?.player.name ?? 'A player no longer on the roster'}</b>, {SPOTS[spot].label.toLowerCase()}. {options.length > 0 ? 'Best available:' : 'Nobody else available plays this position.'}</p>
                <div className="actions">{options.map((c) => <button key={c.player.id} onClick={() => put(spot, c.player.id)}><Icon name="swap" />{c.player.name}</button>)}</div>
              </div>
            )
          })}
        </section>
      )}

      <div className="lineup-work">
        <section className="panel card" aria-label="On the court">
          <div className="turner">
            <button className="square" aria-label="Previous rotation" onClick={() => turn(-1)}><span className="flip"><Icon name="right" /></span></button>
            <h2 aria-live="polite">Rotation {rotation + 1}<small>{name(court[0]!.spot)} serves</small></h2>
            <button className="square" aria-label="Next rotation" onClick={() => turn(1)}><Icon name="right" /></button>
          </div>
          <div className="half-court">
            <p className="net-line">Net</p>
            <ol>
              {[4, 3, 2, 5, 6, 1].map((p) => {
                const c = court[p - 1]!
                return <li key={p} className={c.front ? 'front' : ''}>{token(c.spot, p === 1 ? 'Serving' : undefined)}</li>
              })}
            </ol>
          </div>
          {waiting.length > 0 && <div className="waiting"><h3>Off the court this rotation</h3><div>{waiting.map((s) => <span key={s}>{token(s)}</span>)}</div></div>}
        </section>

        <div className="lineup-side">
          <ScorePanel scores={scores} before={before} range={search.range} missing={missing} standIns={standIns} />
          <section className="panel card" aria-label="All six rotations">
            <h2>All six rotations</h2>
            <ol className="turns">
              {scores.rotations.map((r, i) => (
                <li key={r.server}>
                  <button aria-pressed={i === rotation} onClick={() => move(() => edit({ rotation: i }))}>
                    <b>{i + 1}</b>
                    <span><small>Serves</small>{who(r.server) ? surname(name(r.server)) : name(r.server)} <em>{show('serving', r.serve)}</em> {thin([r.server], 'serving')}</span>
                    <span><small>{r.hitters.length} front-row hitters</small>{r.hitters.map((h) => (who(h) ? surname(name(h)) : name(h))).join(', ')} <em>{show('hitting', r.hit)}</em> {thin(r.hitters, 'attacking')}</span>
                    {scores.weakest === i && <span className="badge low">Weakest</span>}
                  </button>
                </li>
              ))}
            </ol>
            <p className="quiet">Weakest counts the server and the front-row hitters equally.</p>
          </section>
        </div>
      </div>

      <details className="panel card about-lineups">
        <summary>How these numbers work</summary>
        <ul>
          <li>These are practice numbers, not a prediction of a match. Setting, digging and blocking are not recorded, so a suggested setter is chosen on serving only.</li>
          <li>With few reps, a player counts as closer to the team average until there is more to go on. Few means under {report.settings.minReps}. No data counts as average.</li>
          <li>Serve receive is the two outsides and the libero, with float and topspin counted equally. Hitting is the front row only.</li>
          <li>The libero comes in for the back-row middle and does not serve.</li>
          <li>100 is the best any available lineup reaches in that column, and 0 is the lowest.</li>
        </ul>
      </details>

      {picking && (
        <Sheet title={SPOTS[picking].label} onClose={() => setOpen(null)}>
          {spots[picking] && <div className="actions"><button onClick={() => put(picking, null)}>Leave this spot empty</button></div>}
          <ul className="choose">
            {choicesFor(model, system, spots, picking, search.range).map(({ candidate: c, fits, at }) => (
              <li key={c.player.id}>
                <button aria-pressed={at === picking} aria-label={`Choose ${c.player.name}`} onClick={() => put(picking, c.player.id)}>
                  <Face photo={c.player.photo} number={c.player.jersey} label={c.player.name} />
                  <span>
                    <b>{c.player.name} <StatusTag status={c.status} /></b>
                    <small>{[c.player.position ?? 'No position', c.player.height, !fits && `does not usually play ${SPOTS[picking].label.toLowerCase().replace(/ \d$/, '')}`, at && at !== picking && `trades places with ${SPOTS[at].label.toLowerCase()}`].filter(Boolean).join(' · ')}</small>
                    <Figures c={c} spot={picking} />
                  </span>
                  {at === picking && <Icon name="check" />}
                </button>
              </li>
            ))}
          </ul>
        </Sheet>
      )}
      {open?.kind === 'save' && <SaveSheet draft={draft} saved={saved} changed={changed} onSave={save} onDelete={() => setOpen({ kind: 'delete' })} onClose={() => setOpen(null)} />}
      {open?.kind === 'delete' && saved && (
        <Confirm title={`Delete ${saved.name}?`} action="Delete lineup" onCancel={() => setOpen(null)}
          onConfirm={() => void attempt(async () => { await repository.deleteLineup(saved.id); edit({ id: null, name: '' }); return `Deleted ${saved.name}.` })}>
          <p>It is removed for all staff. No stats are affected.</p>
        </Confirm>
      )}
      {open?.kind === 'status' && (
        <AvailabilitySheet repository={repository} availability={report.availability} onSaved={reload} onClose={() => setOpen(null)}
          players={[...model.candidates.values()].map(({ player: p }) => ({ id: p.id, displayName: p.name, jersey: p.jersey, photo: p.photo }))} />
      )}
    </Page>
  )
}

function ScorePanel({ scores, before, range, missing, standIns }: { standIns: ReturnType<typeof assumed>; scores: Scores; before: Scores | null; range: ReturnType<typeof searchLineups>['range']; missing: Spot[] }) {
  const row = (label: string, value: string, was: string | null, score: number | null, detail?: string) => (
    <div className="score-row">
      <dt>{label}{detail && <small>{detail}</small>}</dt>
      <dd>{was !== null && was !== value && <small>{was} <span aria-hidden="true">→</span><span className="sr">changed to</span></small>} <b>{value}</b></dd>
      <dd className="of-100">{score === null ? '–' : <><b>{Math.round(score)}</b><small>/100</small></>}<i aria-hidden="true"><i style={{ width: `${score ?? 0}%` }} /></i></dd>
    </div>
  )
  const total = balanced(scores, range)
  const receive = (s: Scores) => `${show('float', s.float)} / ${show('topspin', s.topspin)}`
  return (
    <section className="panel card" aria-label="Lineup scores">
      <h2>Scores</h2>
      {missing.length > 0 && <p className="quiet">Still needed: {missing.map((s) => SPOTS[s].label.toLowerCase()).join(', ')}.</p>}
      <dl className="lineup-scores">
        {row('Serving', show('serving', scores.serving), before && show('serving', before.serving), outOf100(scores.serving, range?.serving))}
        {row('Serve receive', receive(scores), before && receive(before), outOf100(scores.receive, range?.receive), 'Float / topspin')}
        {row('Hitting', show('hitting', scores.hitting), before && show('hitting', before.hitting), outOf100(scores.hitting, range?.hitting))}
        {row('Balanced', '', null, total)}
      </dl>
      {standIns.map((s) => <p key={s.label} className="quiet">No {s.label} numbers: {s.names.join(', ')}. Counted as the team average.</p>)}
    </section>
  )
}

function SaveSheet({ draft, saved, changed, onSave, onDelete, onClose }: {
  draft: Draft; saved: SavedLineup | undefined; changed: boolean; onSave: (asNew: boolean, name: string) => Promise<void>; onDelete: () => void; onClose: () => void
}) {
  const [name, setName] = useState(draft.name)
  return (
    <Sheet title="Save lineup" onClose={onClose}>
      <form className="stack" onSubmit={(e) => { e.preventDefault(); void onSave(false, name) }}>
        <label>Name<input required value={name} maxLength={LINEUP_NAME_LENGTH} placeholder="Serving six" autoComplete="off" onChange={(e) => setName(e.target.value)} /></label>
        <p className="quiet">All staff can see and change it.</p>
        <div className="actions">
          {saved && <button type="button" onClick={onDelete}>Delete</button>}
          {saved && <button type="button" onClick={() => name.trim() && void onSave(true, name)}>Save as new</button>}
          <button className="primary" disabled={saved && !changed && name === saved.name}>{saved ? 'Save changes' : 'Save'}</button>
        </div>
      </form>
    </Sheet>
  )
}
