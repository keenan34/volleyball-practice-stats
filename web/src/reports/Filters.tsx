import { formatDate } from '../app/HomeScreen'
import { SERVE_LABEL, SERVE_TYPES, isServeType } from '../scoring/scoring'
import type { PracticeBundle } from '../storage/types'
import { writeFilter, type ReportFilter } from './passing'

const EMPTY: ReportFilter = { practiceId: null, from: null, to: null, serveType: null }

/** Keeps the filters in the address, so they survive opening a player and going back. */
export function Filters({ path, filter, bundles }: { path: string; filter: ReportFilter; bundles: PracticeBundle[] }) {
  const set = (patch: Partial<ReportFilter>) => location.replace(`#${path}${writeFilter({ ...filter, ...patch })}`)
  const finished = bundles.filter((b) => b.practice.status === 'finished').reverse()
  const active = writeFilter(filter) !== ''
  return (
    <div className="filters" role="group" aria-label="Filters">
      <label>Practice
        <select aria-label="Practice" value={filter.practiceId ?? ''} onChange={(e) => set({ practiceId: e.target.value || null })}>
          <option value="">All finished practices</option>
          {finished.map(({ practice, drills }) => (
            <option key={practice.id} value={practice.id}>
              {formatDate(practice.localDate)}: {drills.map((d) => d.name).join(', ')}
            </option>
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
