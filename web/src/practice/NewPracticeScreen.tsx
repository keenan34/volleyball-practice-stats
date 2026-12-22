import { useCallback, useState, type FormEvent } from 'react'
import { go, message, useLoad } from '../app/hooks'
import { AddPlayerForm } from '../roster/AddPlayerForm'
import type { ServeType } from '../scoring/scoring'
import type { Player, PracticeRepository, Team } from '../storage/types'
import { localDate } from './localDate'
import { ServeSwitch } from './ServeSwitch'

export function NewPracticeScreen({ repository, team }: { repository: PracticeRepository; team: Team }) {
  const [date, setDate] = useState(() => localDate(new Date(), team.timeZone))
  const [drillName, setDrillName] = useState('Serve receive')
  const [serveType, setServeType] = useState<ServeType | null>(null)
  const [chosen, setChosen] = useState<string[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const load = useCallback(
    async () => (await repository.listPlayers()).filter((p) => p.active),
    [repository],
  )
  const { data: players = [], error: loadError, reload } = useLoad(load)
  const lineup = chosen ?? players.map((p) => p.id)
  const byId = new Map(players.map((p) => [p.id, p]))
  const bench = players.filter((p) => !lineup.includes(p.id))

  const move = (index: number, by: number) => {
    const next = [...lineup]
    const [id] = next.splice(index, 1)
    next.splice(index + by, 0, id!)
    setChosen(next)
  }
  const added = (player: Player) => {
    setChosen([...lineup, player.id])
    reload()
  }
  const submit = async (event: FormEvent) => {
    event.preventDefault()
    if (!serveType) return setError('Choose Float or Topspin before starting.')
    setSaving(true)
    try {
      // Best effort: asks the browser not to clear saved practices.
      navigator.storage?.persist?.().catch(() => {})
      const { practice } = await repository.createPractice({
        localDate: date, drillName, playerIds: lineup, serveType,
      })
      go(`/practice/${practice.id}`)
    } catch (e) {
      setError(message(e))
      setSaving(false)
    }
  }
  return (
    <main className="page">
      <header className="page-head">
        <h1>New practice</h1>
        <nav><a className="button" href="#/">Cancel</a></nav>
      </header>
      {loadError && <p className="alert" role="alert">{loadError}</p>}
      <form id="new-practice" className="card form" onSubmit={submit}>
        <label>Date<input type="date" required value={date} onChange={(e) => setDate(e.target.value)} /></label>
        <label>Drill name
          <input required value={drillName} maxLength={60} onChange={(e) => setDrillName(e.target.value)} />
        </label>
        <div><span className="label">First serve type</span><ServeSwitch value={serveType} onChange={setServeType} /></div>
      </form>
      <section>
        <h2>Passers, in the order they appear during the drill</h2>
        {lineup.length === 0 && <p className="muted">No passers chosen.</p>}
        <ol className="list" aria-label="Lineup">
          {lineup.map((id, i) => {
            const name = byId.get(id)?.displayName ?? 'Loading…'
            return (
              <li key={id} className="card row">
                <strong>{name}</strong>
                <span className="row-actions">
                  <button aria-label={`Move ${name} up`} disabled={i === 0} onClick={() => move(i, -1)}>↑</button>
                  <button aria-label={`Move ${name} down`} disabled={i === lineup.length - 1} onClick={() => move(i, 1)}>↓</button>
                  <button aria-label={`Remove ${name}`} onClick={() => setChosen(lineup.filter((x) => x !== id))}>Remove</button>
                </span>
              </li>
            )
          })}
        </ol>
        {bench.length > 0 && (
          <div className="bench">
            {bench.map((p) => (
              <button key={p.id} onClick={() => setChosen([...lineup, p.id])}>+ {p.displayName}</button>
            ))}
          </div>
        )}
        <AddPlayerForm repository={repository} onAdded={added} />
      </section>
      {error && <p className="alert" role="alert">{error}</p>}
      <button className="primary big" type="submit" form="new-practice" disabled={saving}>Start recording</button>
    </main>
  )
}
