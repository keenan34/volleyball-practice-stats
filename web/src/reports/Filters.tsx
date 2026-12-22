import { formatDate } from '../app/HomeScreen'
import { SERVE_LABEL, SERVE_TYPES, isServeType } from '../scoring/scoring'
import { writeFilter, type ReportFilter, type Session } from './passing'

const EMPTY: ReportFilter = { sessionId: null, from: null, to: null, serveType: null }

export const sessionName = (s: Session): string =>
  s.localDate ? `${formatDate(s.localDate)}${s.source === 'excel' ? ' (Excel)' : ''}` : 'Excel reps without a date'

/** Keeps the filters in the address, so they survive opening a player and going back. */
export function Filters({ path, filter, sessions }: { path: string; filter: ReportFilter; sessions: Session[] }) {
  const set = (patch: Partial<ReportFilter>) => location.replace(`#${path}${writeFilter({ ...filter, ...patch })}`)
  const active = writeFilter(filter) !== ''
  return (
    <div className="filters" role="group" aria-label="Filters">
      <label>Practice
        <select aria-label="Practice" value={filter.sessionId ?? ''} onChange={(e) => set({ sessionId: e.target.value || null })}>
          <option value="">All practices</option>
          {[...sessions].reverse().map((s) => (
            <option key={s.id} value={s.id}>{sessionName(s)}{s.source === 'app' && `: ${s.title}`}</option>
          ))}
        </select>
      </label>
      <label>From<input type="date" value={filter.from ?? ''} onChange={(e) => set({ from: e.target.value || null })} /></label>
      <label>To<input type="date" value={filter.to ?? ''} onChange={(e) => set({ to: e.target.value || null })} /></label>
      <label>Serve
        <select aria-label="Serve" value={filter.serveType ?? ''} onChange={(e) => set({ serveType: isServeType(e.target.value) ? e.target.value : null })}>
          <option value="">Both</option>
          {SERVE_TYPES.map((s) => <option key={s} value={s}>{SERVE_LABEL[s]}</option>)}
        </select>
      </label>
      {active && <button onClick={() => set(EMPTY)}>Clear filters</button>}
    </div>
  )
}
