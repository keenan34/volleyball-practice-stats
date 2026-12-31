import { useState } from 'react'
import { datePart, formatDate } from '../app/format'
import { SERVE_LABEL, SERVE_TYPES, isServeType } from '../scoring/scoring'
import { isAllPractices, writeFilter, type ReportFilter, type Session } from './passing'

const EMPTY: ReportFilter = { sessionId: null, from: null, to: null, last: null, serveType: null }

export const sessionName = (s: Session): string =>
  s.localDate ? `${formatDate(s.localDate)}${s.source === 'excel' ? ' (Excel)' : ''}` : 'Excel reps without a date'

/** Short enough to read inside a closed picker. A second practice on one day also gets its name. */
function optionName(s: Session, all: readonly Session[]): string {
  if (!s.localDate) return 'Undated Excel reps'
  const day = datePart(s.localDate, { month: 'short', day: 'numeric', year: 'numeric' })
  const twin = all.some((o) => o !== s && o.localDate === s.localDate)
  return `${day}${s.source === 'excel' ? ' (Excel)' : twin ? `: ${s.title}` : ''}`
}

/** One range for every report. It lives in the address, so it survives opening a player and coming back. */
export function useRange(path: string, filter: ReportFilter, sessions: readonly Session[], keep: Record<string, string> = {}) {
  const [custom, setCustom] = useState(false)
  const set = (patch: Partial<ReportFilter>) => {
    const q = new URLSearchParams(writeFilter({ ...filter, ...patch }).slice(1))
    for (const [k, v] of Object.entries(keep)) q.set(k, v)
    location.replace(`#${path}${q.size ? `?${q}` : ''}`)
  }
  const dates = custom || filter.from !== null || filter.to !== null
  const value = filter.sessionId ?? (dates ? 'dates' : filter.last ? 'last' : '')
  const chosen = sessions.find((s) => s.id === filter.sessionId)
  const clear = () => { setCustom(false); set(EMPTY) }
  const picker = (
    <select className="range" aria-label="Practice range" value={value} onChange={(e) => {
      const v = e.target.value
      setCustom(v === 'dates')
      const base = { sessionId: null, from: null, to: null, last: null }
      if (v === 'last') set({ ...base, last: 5 })
      else if (v === '' || v === 'dates') set(base)
      else set({ ...base, sessionId: v })
    }}>
      <option value="">All practices</option>
      <option value="last">Last {filter.last ?? 5} practices</option>
      <option value="dates">Choose dates</option>
      {sessions.filter((s) => s.localDate !== null).map((s) => <option key={s.id} value={s.id}>{optionName(s, sessions)}</option>)}
    </select>
  )
  const context = (dates || chosen) && (
    <div className="range-context">
      {chosen && <p><b>{sessionName(chosen)}</b>{chosen.source === 'app' && `: ${chosen.title}`}</p>}
      {dates && (
        <>
          <label>From<input type="date" value={filter.from ?? ''} onChange={(e) => set({ from: e.target.value || null })} /></label>
          <label>To<input type="date" value={filter.to ?? ''} onChange={(e) => set({ to: e.target.value || null })} /></label>
        </>
      )}
      <button onClick={clear}>Show all practices</button>
    </div>
  )
  const serve = (
    <select aria-label="Serve" value={filter.serveType ?? ''} onChange={(e) => set({ serveType: isServeType(e.target.value) ? e.target.value : null })}>
      <option value="">Both serves</option>
      {SERVE_TYPES.map((s) => <option key={s} value={s}>{SERVE_LABEL[s]} only</option>)}
    </select>
  )
  return { picker, context, serve, all: isAllPractices(filter), clear }
}
