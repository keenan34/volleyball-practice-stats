import { useMemo, useState } from 'react'
import { useTeam } from '../cloud/session'
import { count, repCount } from '../app/format'
import { message, useMedia } from '../app/hooks'
import { Icon } from '../app/Icon'
import { move } from '../app/motion'
import { Note, Page, Sheet, type Said } from '../app/ui'
import { overviewCsv, overviewFilename } from '../exports/overviewCsv'
import { saveFile } from '../exports/saveFile'
import { statsCsv, statsFilename } from '../exports/statsCsv'
import { reportCsv, summaryFilename } from '../exports/summaryCsv'
import type { Role } from '../lineups/rotation'
import type { PracticeRepository } from '../storage/types'
import { SKILLS, type Skill } from './board'
import { columnsFor, NEEDS, SHORT, sortPlayers, type Sort } from './columns'
import { comparable, Comparison } from './CompareScreen'
import { Court, Segments } from './Court'
import { useRange } from './Filters'
import { writeFilter } from './passing'
import { Profile } from './Profile'
import { PhoneList, RankingTable, rule, type Display } from './Rankings'
import { buildReport, filterByPosition, filterHistoryStats, positionsIn, searchPlayers, teamReps } from './reportModel'
import { openGuide } from './ScoringGuide'
import { SkillDetail } from './SkillDetail'
import { statRows, VIEWS, type ReportView } from './stats'
import { TargetsForm } from './TargetsForm'
import { TeamStrip } from './TeamStrip'
import { useReport } from './useReport'

const SHORT_TAB: Record<ReportView, string> = { players: 'Players', passing: 'Pass', attacking: 'Attack', serving: 'Serve', 'short-court': 'Short court' }
const FOCUS: Record<ReportView, Skill | null> = { players: null, passing: 'topspin', attacking: 'attacking', serving: 'serving', 'short-court': 'short-court' }
const DISPLAYS: { value: Display; label: string; about: string }[] = [
  { value: 'rank', label: 'Team rank', about: 'A colored rank beside each result' },
  { value: 'reps', label: 'Rep counts', about: 'How many reps each result comes from' },
  { value: 'scores', label: 'Results only', about: 'The quietest view' },
  { value: 'heat', label: 'Heatmap', about: 'Stronger color means further from average' },
]
/** Marks the lowest-first half of the phone's sort list. */
const LOW = 'low'
const DISPLAY_KEY = 'lfc-table-display'
const savedDisplay = (): Display => DISPLAYS.find((d) => d.value === localStorage.getItem(DISPLAY_KEY))?.value ?? 'rank'

/** Kept while the app is open, so coming back from a player lands on the same list. */
const kept: { search: string; position: Role | ''; selected: string | null; sort: Partial<Record<ReportView, Sort>>; court: boolean; lead: 'topspin' | 'float' } = {
  search: '', position: '', selected: null, sort: {}, court: false, lead: 'topspin',
}
function useKept<K extends keyof typeof kept>(key: K) {
  const [value, set] = useState(kept[key])
  return [value, (next: (typeof kept)[K]) => { kept[key] = next; set(next) }] as const
}

type Open = { kind: 'detail'; skill: Skill | 'reps'; id: string | null } | { kind: 'profile' } | { kind: 'display' } | { kind: 'targets' } | { kind: 'compare'; a: string | null; b: string | null } | null

export function ReportScreen({ repository, query, view }: { repository: PracticeRepository; query: string; view: ReportView }) {
  const { filter, report, error, reload } = useReport(repository, query)
  const { canManage } = useTeam()
  const model = useMemo(() => (report ? buildReport(report, filter) : null), [report, filter])
  const range = useRange('/reports', { ...filter, serveType: view === 'passing' ? filter.serveType : null }, report?.sessions ?? [], view === 'passing' ? {} : { view })
  const [search, setSearch] = useKept('search')
  const [position, setPosition] = useKept('position')
  const [selected, setSelected] = useKept('selected')
  const [sorts, setSorts] = useKept('sort')
  const [court, setCourt] = useKept('court')
  const [lead, setLead] = useKept('lead')
  const [display, setDisplay] = useState(savedDisplay)
  const [open, setOpen] = useState<Open>(null)
  const [searching, setSearching] = useState(search !== '')
  const [note, setNote] = useState<Said>(null)
  const beside = useMedia('(min-width: 68.8125em)')
  const phone = useMedia('(max-width: 46.875em)')

  const rangeQuery = writeFilter({ ...filter, serveType: null })
  const tabs = (
    <nav className="report-tabs" aria-label="Report" data-qa-fit>
      {VIEWS.map((v) => {
        const q = new URLSearchParams(rangeQuery.slice(1))
        if (v.view !== 'passing') q.set('view', v.view)
        return (
          <a key={v.view} href={`#/reports${q.size ? `?${q}` : ''}`} aria-current={v.view === view ? 'page' : undefined} aria-label={v.label}>
            <span className="long">{v.label}</span><span className="short">{SHORT_TAB[v.view]}</span>
          </a>
        )
      })}
    </nav>
  )
  if (!report || !model) {
    return <Page title="Player analytics" hideTitle={phone}>{tabs}{error ? <p className="alert" role="alert">{error}</p> : <div className="panel loading" role="status">Adding up stats…</div>}</Page>
  }

  const focus = view === 'passing' ? filter.serveType ?? lead : FOCUS[view]
  const columns = columnsFor(view, model, view === 'passing' ? filter.serveType : null)
  const sort = sorts[view] && [...columns.map((c) => c.id), 'player', NEEDS].includes(sorts[view].id) ? sorts[view] : { id: view === 'players' ? 'player' : view === 'passing' ? filter.serveType ?? 'topspin' : view, first: true }
  const setSort = (next: Sort) => setSorts({ ...sorts, [view]: next })
  const inView = model.roster.filter((p) => (view === 'players' ? true : view === 'passing' ? p.passing : p.metrics[view].entry))
  const positions = positionsIn(model.roster)
  const shown = sortPlayers(searchPlayers(filterByPosition(inView, position), search), columns, sort, model)
  const current = shown.find((p) => p.id === selected) ?? shown[0] ?? null
  const title = view === 'players' ? 'Player rankings' : VIEWS.find((v) => v.view === view)!.label
  const pool = Object.fromEntries(SKILLS.map(({ skill }) => [skill, { ranked: model.boards[skill].ranked.length, hasTarget: model.boards[skill].hasTarget }])) as Record<Skill, { ranked: number; hasTarget: boolean }>
  const select = (id: string) => {
    setSelected(id)
    if (!beside) setOpen({ kind: 'profile' })
  }
  const showCourt = court && focus !== null && inView.length > 0
  // Phones have no column headings, so the key says what each color is measured against.
  const skills = columns.flatMap((c) => c.skill ?? [])
  const rules = [['target', 'coach’s targets'], ['team', 'team average'], ['even', 'even record']].flatMap(([key, text]) => {
    const names = skills.filter((s) => rule(s, pool[s].hasTarget) === key).map((s) => SHORT[s])
    return names.length ? `${names.join(', ')}: ${text}.` : []
  }).join(' ')
  const displayButton = <button className="square" aria-label="Table display" title="Table display" onClick={() => setOpen({ kind: 'display' })}><Icon name="sliders" /></button>
  const colorKey = (showCourt || display === 'rank' || display === 'heat') && (
    <div className="color-key">
      <p className="badges"><span className="badge strong">Strong</span><span className="badge middle">In between</span><span className="badge low">Needs work</span><span className="badge limited">Few</span></p>
      {phone && <p className="quiet">{rules}</p>}
    </div>
  )
  const list = {
    title, players: shown, columns, sort, onSort: setSort, selected: current?.id ?? null, onSelect: select, display, pool, opensSheet: !beside,
    onDetail: (skill: Skill, id: string) => { setSelected(id); setOpen({ kind: 'detail', skill, id }) },
  }

  const save = async () => {
    try {
      const [name, text] = view === 'players' ? [overviewFilename(), overviewCsv(model.roster)]
        : view === 'passing' ? [summaryFilename(null), reportCsv(report.chosen, report.bundles, filter.serveType)]
          : [statsFilename(view), statsCsv(view, statRows(filterHistoryStats(report.history, report.chosen, filter), report.players, view))]
      const result = await saveFile(name, text)
      setNote(result === 'cancelled' ? { text: 'Export cancelled.', bad: true } : { text: `Exported ${name}` })
    } catch (e) {
      setNote({ text: `Export failed: ${message(e)}`, bad: true })
    }
  }

  const { chosen, sessions, drafts, settings } = report
  const dated = chosen.filter((s) => s.localDate !== null).length
  const undated = chosen.length > dated
  const reps = view === 'passing' && filter.serveType ? inView.reduce((n, p) => n + p.passing![filter.serveType!].reps, 0) : teamReps(chosen)
  const missingTotals = !model.hasTotals && report.history !== null && report.history.stats.length > 0
  const empty = view === 'players' ? model.roster.length === 0 : inView.length === 0
  const opened = open?.kind === 'detail' && open.id ? model.roster.find((p) => p.id === open.id) ?? null : null
  const profile = current && (
    <Profile player={current} model={model} focus={focus} query={writeFilter(filter)}
      onDetail={(skill) => setOpen({ kind: 'detail', skill, id: current.id })} onCompare={() => setOpen({ kind: 'compare', a: current.id, b: null })} />
  )

  return (
    <Page title="Player analytics" hideTitle={phone} actions={(
      <>
        {range.picker}
        <button onClick={save} disabled={empty} aria-label="Export"><Icon name="download" /><span className="long">Export</span></button>
        <button className="dark" disabled={comparable(model).length < 2} onClick={() => setOpen({ kind: 'compare', a: current?.id ?? null, b: null })}><Icon name="compare" /><span>Compare<span className="long"> players</span></span></button>
      </>
    )}>
      {tabs}
      {range.context}
      {error && <p className="alert" role="alert">{error}</p>}
      <Note note={note} />
      <TeamStrip model={model} onOpen={(skill) => setOpen({ kind: 'detail', skill, id: null })} />
      {empty ? (
        <section className="panel empty" data-testid="empty">
          <h2>{view === 'players' ? 'No players yet' : `No ${title.toLowerCase()} results here`}</h2>
          <p>
            {view === 'players' ? (canManage ? 'Add your roster and everyone appears here.' : 'An admin can add the roster.')
              : view === 'passing' ? (sessions.length > 0 ? 'No finished practice matches this range.' : 'Finish a practice and its reps appear here.')
                : missingTotals ? 'These totals come from Excel without dates, so they show for all practices only.'
                  : 'These totals come from the Excel workbook. An admin can add them with Import Excel.'}
          </p>
          {view === 'players' && canManage ? <a className="button primary" href="#/roster">Add players</a>
            : !range.all ? <button onClick={range.clear}>All practices</button> : view !== 'passing' && canManage ? <a className="button" href="#/import">Import Excel</a> : null}
        </section>
      ) : (
        <div className={`workspace${showCourt || !beside ? ' single' : ''}`}>
          <section className="panel matrix" aria-label={title}>
            <div className="tools">
              <h2 className={phone && shown.length === inView.length ? 'sr' : undefined}>{title} <span className={`count-tag${shown.length === inView.length ? ' all' : ''}`}>{shown.length === inView.length ? shown.length : `${shown.length} of ${inView.length}`}</span></h2>
              {focus && (
                <Segments label="View" value={court ? 'court' : 'table'} onChange={(v) => setCourt(v === 'court')} options={[{ value: 'table', label: phone ? 'List' : 'Table' }, { value: 'court', label: 'Court' }]} />
              )}
              {view === 'players' && (
                <button className="needs-switch" aria-pressed={sort.id === NEEDS} onClick={() => move(() => setSort({ id: sort.id === NEEDS ? 'player' : NEEDS, first: true }))}>Needs work</button>
              )}
              {phone && !showCourt && (
                <div className="phone-sort">
                  <select aria-label="Sort by" value={sort.id === NEEDS || sort.first ? sort.id : `${sort.id} ${LOW}`} onChange={(e) => { const [id, low] = e.target.value.split(' '); move(() => setSort({ id: id!, first: !low })) }}>
                    <option value="player">Number</option>
                    {view === 'players' && <option value={NEEDS}>Most red</option>}
                    {[['Highest first', ''], ['Lowest first', ` ${LOW}`]].map(([label, end]) => (
                      <optgroup key={label} label={label}>{columns.filter((c) => c.value).map((c) => <option key={c.id} value={c.id + end}>{c.skill ? SHORT[c.skill] : c.spoken ?? c.head}</option>)}</optgroup>
                    ))}
                  </select>
                </div>
              )}
              {!phone && colorKey}
              <div className="tools-end">
                {view === 'passing' && range.serve}
                {!showCourt && positions.length > 0 && (
                  <select className="pos-filter" aria-label="Position" value={position} onChange={(e) => setPosition(e.target.value as Role | '')}>
                    <option value="">All pos.</option>
                    {positions.map((p) => <option key={p.value} value={p.value}>{p.label}</option>)}
                  </select>
                )}
                {!showCourt && (
                  <>
                    {phone && <button className="square" aria-label="Search" aria-expanded={searching} onClick={() => { setSearch(''); setSearching(!searching) }}><Icon name="search" /></button>}
                    {(!phone || searching) && <label className="search"><Icon name="search" size={17} /><input type="search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search" aria-label="Search players by name or number" autoComplete="off" autoFocus={phone} /></label>}
                    {displayButton}
                  </>
                )}
                {view === 'passing' && canManage && <button aria-label="Targets" title="Passing targets" onClick={() => setOpen({ kind: 'targets' })}><Icon name="target" /><span className="long">Targets</span></button>}
              </div>
            </div>
            {phone && colorKey}
            {showCourt ? (
              <div className="court-panel">
                {view === 'passing' && !filter.serveType && <Segments label="Serve on the court" value={lead} onChange={setLead} options={[{ value: 'topspin', label: 'Topspin' }, { value: 'float', label: 'Float' }]} />}
                <Court board={model.boards[focus]} query={writeFilter(filter)} />
              </div>
            ) : shown.length === 0 ? (
              <div className="empty">
                <h3>No matching players</h3>
                <button onClick={() => { setSearch(''); setPosition('') }}>{search && position ? 'Clear filters' : position ? 'All positions' : 'Clear search'}</button>
              </div>
            ) : phone ? <PhoneList {...list} /> : <RankingTable {...list} />}
            <div className="matrix-foot">
              <button className="link" onClick={openGuide}>Scoring guide</button>
              <p className="quiet" data-testid="scope">
                {view === 'players' || view === 'passing'
                  ? <>{repCount(reps)}{chosen.length > 0 && <> from {[dated > 0 && count(dated, 'practice'), undated && 'undated Excel totals'].filter(Boolean).join(' and ')}</>}.</>
                  : 'Totals from the Excel workbook, which have no dates.'}
                {view !== 'short-court' && ` Ranks need ${settings.minReps} reps.`}
                {(view === 'players' || view === 'passing') && drafts > 0 && ` ${count(drafts, 'unfinished practice')} not included.`}
                {(view === 'players' || view === 'passing') && !range.all && sessions.some((s) => s.localDate === null) && filter.sessionId === null && ' Excel reps without a date are left out of this range.'}
                {view === 'players' && missingTotals && ' Attack, serve and short court have no dates, so they show for all practices only.'}
              </p>
            </div>
          </section>
          {!showCourt && beside && <aside className="panel inspector" aria-label="Selected player">{profile ?? <p className="empty">No player selected</p>}</aside>}
        </div>
      )}

      {open?.kind === 'profile' && !beside && profile && <Sheet title="Player profile" onClose={() => setOpen(null)}>{profile}</Sheet>}
      {open?.kind === 'detail' && (open.id === null || opened) && (
        <SkillDetail skill={open.skill} player={opened} model={model} settings={settings} onClose={() => setOpen(null)} onProfile={opened && !beside ? () => setOpen({ kind: 'profile' }) : undefined} />
      )}
      {open?.kind === 'compare' && <Sheet title="Compare players" wide onClose={() => setOpen(null)}><Comparison model={model} a={open.a} b={open.b} onChange={(a, b) => setOpen({ kind: 'compare', a, b })} /></Sheet>}
      {open?.kind === 'targets' && <Sheet title="Passing targets" onClose={() => setOpen(null)}><TargetsForm repository={repository} settings={settings} onSaved={reload} /></Sheet>}
      {open?.kind === 'display' && (
        <Sheet title="Table display" onClose={() => setOpen(null)}>
          <div className="choices-list" role="group" aria-label="Show beside each result">
            {DISPLAYS.map((d) => (
              <button key={d.value} aria-pressed={d.value === display} onClick={() => { localStorage.setItem(DISPLAY_KEY, d.value); setDisplay(d.value); setOpen(null) }}>
                <span><b>{d.label}</b><small>{d.about}</small></span>{d.value === display && <Icon name="check" />}
              </button>
            ))}
          </div>
        </Sheet>
      )}
    </Page>
  )
}
