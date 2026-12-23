import { useCallback, useState, type FormEvent } from 'react'
import { go, message, useLoad } from '../app/hooks'
import { Icon } from '../app/Icon'
import { Face, Missing, Page } from '../app/ui'
import { useTeam } from '../cloud/session'
import { AddPlayerForm } from '../roster/AddPlayerForm'
import type { ServeType } from '../scoring/scoring'
import type { Player, PracticeRepository, Team } from '../storage/types'
import { localDate } from './localDate'
import { PasserPicker } from './PasserPicker'
import { ServeSwitch } from './ServeSwitch'

/** Starts a practice, or adds a drill to the practice given. */
export function NewDrillScreen({
  repository, team, practiceId,
}: { repository: PracticeRepository; team: Team; practiceId: string | null }) {
  const { canManage } = useTeam()
  const [date, setDate] = useState(() => localDate(new Date(), team.timeZone))
  const [drillName, setDrillName] = useState('Serve receive')
  const [serveType, setServeType] = useState<ServeType | null>(null)
  const [chosen, setChosen] = useState<string[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const load = useCallback(async () => {
    const number = (p: Player) => Number(p.jersey || 999)
    const players = (await repository.listPlayers()).filter((p) => p.active).sort((a, b) => number(a) - number(b))
    const status = new Map((await repository.listAvailability()).map((a) => [a.id, a.status]))
    const well = players.filter((p) => status.get(p.id) !== 'out')
    if (!practiceId) {
      const newest = (await repository.listPractices()).find((p) => p.activeReps > 0)
      const last = newest && (await repository.getPractice(newest.practice.id))
      const passed = new Set(last?.receptions.filter((r) => r.voidedAt === null).map((r) => r.playerId))
      const usual = well.filter((p) => passed.has(p.id)).map((p) => p.id)
      return { players, status, usual: usual.length > 0 ? usual : well.map((p) => p.id), fromLast: usual.length > 0 }
    }
    const practice = await repository.getPractice(practiceId)
    if (!practice) return null
    // Start from the previous drill's lineup, which is usually still on court.
    const active = new Set(well.map((p) => p.id))
    const last = practice.drills.at(-1)?.lineup.filter((e) => e.active).map((e) => e.playerId) ?? []
    return { players, status, usual: last.filter((id) => active.has(id)), fromLast: false }
  }, [repository, practiceId])
  const { data, error: loadError, reload } = useLoad(load)
  if (data === null || loadError) return <Missing error={loadError} />

  const players = data?.players ?? []
  const lineup = chosen ?? data?.usual ?? []
  const byId = new Map(players.map((p) => [p.id, p]))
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
      const input = { drillName, playerIds: lineup, serveType }
      if (practiceId) {
        const drill = await repository.addDrill(practiceId, input)
        return go(`/practice/${practiceId}/drill/${drill.id}`)
      }
      // Best effort: asks the browser not to clear saved practices.
      navigator.storage?.persist?.().catch(() => {})
      const { practice } = await repository.createPractice({ ...input, localDate: date })
      go(`/practice/${practice.id}`)
    } catch (e) {
      setError(message(e))
      setSaving(false)
    }
  }
  return (
    <Page title={practiceId ? 'Add a drill' : 'New practice'} narrow actions={<a className="button" href={practiceId ? `#/practice/${practiceId}/review` : '#/practices'}>Cancel</a>}>
      <div className="setup">
        <form className="panel card" id="setup" onSubmit={submit}>
          {!practiceId && (
            <label>Date<input type="date" required value={date} onChange={(e) => setDate(e.target.value)} /></label>
          )}
          <label>Drill name
            <input required value={drillName} maxLength={60} onChange={(e) => setDrillName(e.target.value)} />
          </label>
          <div className="field"><span>First serve type</span><ServeSwitch value={serveType} onChange={setServeType} /></div>
          {error && <p className="alert" role="alert">{error}</p>}
          <button className="primary start" type="submit" disabled={saving}>Start recording</button>
        </form>
        <section className="panel card">
          <h2>Passers</h2>
          <p className="quiet">{data?.fromLast ? 'These are the passers from your last practice. ' : ''}Tap to add or take out.</p>
          <PasserPicker people={players.map((p) => ({ id: p.id, name: p.displayName, jersey: p.jersey, photo: p.photo, status: data?.status.get(p.id) }))} chosen={new Set(lineup)}
            onToggle={(id) => setChosen(lineup.includes(id) ? lineup.filter((x) => x !== id) : [...lineup, id])} />
          <div className="actions pick-all">
            <button onClick={() => setChosen(players.map((p) => p.id))} disabled={lineup.length === players.length}>Everyone</button>
            <button onClick={() => setChosen([])} disabled={lineup.length === 0}>Clear</button>
          </div>
          <h3>Order on screen</h3>
          {data && lineup.length === 0 && <p>No passers chosen.</p>}
          <ol className="lineup" aria-label="Lineup">
            {lineup.map((id, i) => {
              const player = byId.get(id)
              const name = player?.displayName ?? 'Loading…'
              return (
                <li key={id}>
                  <Face photo={player?.photo} number={player?.jersey ?? ''} label={name} />
                  <strong>{name}</strong>
                  <button aria-label={`Move ${name} up`} disabled={i === 0} className="square" onClick={() => move(i, -1)}><Icon name="up" /></button>
                  <button aria-label={`Move ${name} down`} disabled={i === lineup.length - 1} className="square" onClick={() => move(i, 1)}><Icon name="down" /></button>
                </li>
              )
            })}
          </ol>
          <h3>New player</h3>
          {canManage ? <AddPlayerForm repository={repository} onAdded={added} /> : <p>Someone missing? Ask an admin to add them to the roster.</p>}
        </section>
      </div>
    </Page>
  )
}
