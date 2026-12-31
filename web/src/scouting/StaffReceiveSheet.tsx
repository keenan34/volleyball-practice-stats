import { useState } from 'react'
import { message } from '../app/hooks'
import { Icon } from '../app/Icon'
import { Sheet } from '../app/ui'
import { formatGrade, formatRate, type GradeCounts } from '../scoring/scoring'
import { compareRoster, newFor } from './opponentRoster'
import { primaryPassers } from './insights'
import { countSum, EMPTY_GRADES, hasStaffReps, summarizeStaffReceive } from './staffReceive'
import type { ScoutingReport, StaffReceiveEntry } from './types'

const GRADES = ['n3', 'n2', 'n1', 'n0'] as const
const LABEL: Record<(typeof GRADES)[number], string> = { n3: '3', n2: '2', n1: '1', n0: '0' }

interface DraftRow {
  id: string
  jersey: string
  name: string
  all: GradeCounts
  float: GradeCounts
  topspin: GradeCounts
}

function initialRows(report: ScoutingReport): { rows: DraftRow[]; split: boolean } {
  const existing = new Map((report.staffReceive ?? []).map((e) => [e.id, e]))
  const split = (report.staffReceive ?? []).some((e) => countSum(e.float) > 0 || countSum(e.topspin) > 0)
  const change = report.roster ? compareRoster(report.players, report.roster) : null
  const nowById = new Map(change?.back.map((b) => [b.player.id, b.now]))
  const rows: DraftRow[] = []
  const seen = new Set<string>()

  const push = (id: string, jersey: string, name: string) => {
    if (seen.has(id)) return
    seen.add(id)
    const saved = existing.get(id)
    rows.push({
      id,
      jersey: saved?.jersey || jersey,
      name: saved?.name || name,
      all: saved?.all ? { ...saved.all } : EMPTY_GRADES(),
      float: saved?.float ? { ...saved.float } : EMPTY_GRADES(),
      topspin: saved?.topspin ? { ...saved.topspin } : EMPTY_GRADES(),
    })
  }

  for (const p of primaryPassers(report.players)) {
    const now = nowById.get(p.id)
    push(p.id, now?.jersey ?? p.jersey, now?.name ?? p.name)
  }
  for (const p of newFor('pass', change?.fresh ?? [])) {
    push(`new-${p.jersey}-${p.name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`, p.jersey, p.name)
  }
  for (const e of report.staffReceive ?? []) {
    push(e.id, e.jersey, e.name)
  }
  return { rows, split }
}

const parseCount = (raw: string): number => {
  const n = Math.floor(Number(raw))
  return Number.isFinite(n) && n > 0 ? Math.min(9999, n) : 0
}

export function StaffReceiveSheet({
  report,
  shared,
  onSave,
  onClose,
}: {
  report: ScoutingReport
  shared: boolean
  onSave: (entries: StaffReceiveEntry[]) => Promise<void>
  onClose: () => void
}) {
  const init = initialRows(report)
  const [rows, setRows] = useState<DraftRow[]>(init.rows)
  const [split, setSplit] = useState(init.split)
  const [newJersey, setNewJersey] = useState('')
  const [newName, setNewName] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const setCount = (idx: number, bucket: 'all' | 'float' | 'topspin', key: (typeof GRADES)[number], value: string) => {
    setRows((prev) =>
      prev.map((r, i) => (i === idx ? { ...r, [bucket]: { ...r[bucket], [key]: parseCount(value) } } : r)),
    )
    setError(null)
  }

  const clearRow = (idx: number) => {
    setRows((prev) =>
      prev.map((r, i) => (i === idx ? { ...r, all: EMPTY_GRADES(), float: EMPTY_GRADES(), topspin: EMPTY_GRADES() } : r)),
    )
  }

  const addPlayer = () => {
    const name = newName.trim()
    if (!name) return
    const jersey = newJersey.trim()
    const id = `staff-${crypto.randomUUID().slice(0, 8)}`
    setRows((prev) => [...prev, { id, jersey, name, all: EMPTY_GRADES(), float: EMPTY_GRADES(), topspin: EMPTY_GRADES() }])
    setNewJersey('')
    setNewName('')
  }

  const save = async () => {
    setBusy(true)
    setError(null)
    try {
      const now = new Date().toISOString()
      const entries: StaffReceiveEntry[] = rows
        .map((r): StaffReceiveEntry => {
          const entry: StaffReceiveEntry = { id: r.id, jersey: r.jersey, name: r.name, updatedAt: now }
          if (split) {
            if (countSum(r.float) > 0) entry.float = r.float
            if (countSum(r.topspin) > 0) entry.topspin = r.topspin
          } else if (countSum(r.all) > 0) {
            entry.all = r.all
          }
          return entry
        })
        .filter(hasStaffReps)
      await onSave(entries)
      onClose()
    } catch (e) {
      setError(message(e))
      setBusy(false)
    }
  }

  const toggleSplit = (next: boolean) => {
    if (next === split) return
    // When switching modes, carry counts cleanly if the target side is empty.
    setRows((prev) =>
      prev.map((r) => {
        if (next) {
          if (countSum(r.float) === 0 && countSum(r.topspin) === 0 && countSum(r.all) > 0) {
            return { ...r, float: { ...r.all }, all: EMPTY_GRADES() }
          }
        } else if (countSum(r.all) === 0 && (countSum(r.float) > 0 || countSum(r.topspin) > 0)) {
          return {
            ...r,
            all: {
              n0: r.float.n0 + r.topspin.n0,
              n1: r.float.n1 + r.topspin.n1,
              n2: r.float.n2 + r.topspin.n2,
              n3: r.float.n3 + r.topspin.n3,
            },
          }
        }
        return r
      }),
    )
    setSplit(next)
  }

  const previewOf = (r: DraftRow) =>
    summarizeStaffReceive({
      id: r.id,
      jersey: r.jersey,
      name: r.name,
      ...(split ? { float: r.float, topspin: r.topspin } : { all: r.all }),
      updatedAt: '',
    })

  return (
    <Sheet title="Staff Receive Stats (0–3 scale)" wide onClose={onClose}>
      <div className="stack">
        <p className="quiet">
          Enter opponent serve-receive counts graded on our 0–3 scale. These appear alongside VolleyMetrics in the scout report
          and stay saved if you re-import the PDF.{shared && ' Synced with all staff.'}
        </p>

        <div className="scout-staff-bar">
          <div className="segments" role="group" aria-label="Grade entry mode">
            <button type="button" aria-pressed={!split} onClick={() => toggleSplit(false)}>
              Overall (0–3)
            </button>
            <button type="button" aria-pressed={split} onClick={() => toggleSplit(true)}>
              Split Float / Topspin
            </button>
          </div>
        </div>

        <div className="scout-table-wrap">
          <table className="scout-table scout-staff-table">
            <thead>
              <tr>
                <th>Passer</th>
                {split && <th>Serve</th>}
                {GRADES.map((g) => (
                  <th key={g}>{LABEL[g]}</th>
                ))}
                <th>Avg</th>
                <th>GP%</th>
                <th>Reps</th>
                <th aria-label="Clear" />
              </tr>
            </thead>
            <tbody>
              {rows.map((r, idx) => {
                const summary = previewOf(r)
                const who = `${r.jersey ? `#${r.jersey} ` : ''}${r.name}`
                if (!split) {
                  return (
                    <tr key={r.id}>
                      <td><b>{who}</b></td>
                      {GRADES.map((g) => (
                        <td key={g}>
                          <input
                            type="number"
                            min={0}
                            inputMode="numeric"
                            aria-label={`${who} grade ${LABEL[g]}`}
                            value={r.all[g] === 0 ? '' : r.all[g]}
                            placeholder="0"
                            onChange={(e) => setCount(idx, 'all', g, e.target.value)}
                          />
                        </td>
                      ))}
                      <td><b>{formatGrade(summary.total.meanGrade)}</b></td>
                      <td>{formatRate(summary.total.grade2PlusRate)}</td>
                      <td>{summary.total.reps || '—'}</td>
                      <td>
                        {summary.total.reps > 0 && (
                          <button type="button" className="bare square" aria-label={`Clear ${who}`} onClick={() => clearRow(idx)}>
                            <Icon name="close" size={14} />
                          </button>
                        )}
                      </td>
                    </tr>
                  )
                }
                return (['float', 'topspin'] as const).map((bucket, bi) => {
                  const m = bucket === 'float' ? summary.float : summary.topspin
                  return (
                    <tr key={`${r.id}-${bucket}`} className={bi === 1 ? 'staff-split-end' : ''}>
                      {bi === 0 && <td rowSpan={2}><b>{who}</b></td>}
                      <td><small>{bucket === 'float' ? 'Float' : 'Topspin'}</small></td>
                      {GRADES.map((g) => (
                        <td key={g}>
                          <input
                            type="number"
                            min={0}
                            inputMode="numeric"
                            aria-label={`${who} ${bucket} grade ${LABEL[g]}`}
                            value={r[bucket][g] === 0 ? '' : r[bucket][g]}
                            placeholder="0"
                            onChange={(e) => setCount(idx, bucket, g, e.target.value)}
                          />
                        </td>
                      ))}
                      <td><b>{m ? formatGrade(m.meanGrade) : '—'}</b></td>
                      <td>{m ? formatRate(m.grade2PlusRate) : '—'}</td>
                      <td>{m?.reps || '—'}</td>
                      {bi === 0 && (
                        <td rowSpan={2}>
                          {summary.total.reps > 0 && (
                            <button type="button" className="bare square" aria-label={`Clear ${who}`} onClick={() => clearRow(idx)}>
                              <Icon name="close" size={14} />
                            </button>
                          )}
                        </td>
                      )}
                    </tr>
                  )
                })
              })}
            </tbody>
          </table>
        </div>

        <div className="scout-staff-add">
          <input
            type="text"
            className="jersey-in"
            placeholder="#"
            aria-label="New passer jersey"
            maxLength={6}
            value={newJersey}
            onChange={(e) => setNewJersey(e.target.value)}
          />
          <input
            type="text"
            placeholder="Add another opponent passer…"
            aria-label="New passer name"
            maxLength={60}
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && addPlayer()}
          />
          <button type="button" onClick={addPlayer} disabled={!newName.trim()}>
            <Icon name="plus" size={15} />Add player
          </button>
        </div>

        {error && <p className="alert" role="alert">{error}</p>}

        <div className="actions">
          <button type="button" onClick={onClose}>Cancel</button>
          <button type="button" className="primary" disabled={busy} onClick={() => void save()}>
            {busy ? 'Saving…' : 'Save 0–3 stats'}
          </button>
        </div>
      </div>
    </Sheet>
  )
}
