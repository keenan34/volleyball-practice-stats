import { useCallback, useEffect, useState } from 'react'
import { message, useLoad } from '../app/hooks'
import { Icon } from '../app/Icon'
import { Face, Page, Sheet } from '../app/ui'
import { TEAM_DATA_EVENT, useTeam } from '../cloud/session'
import { AvailabilitySheet, StatusTag } from '../lineups/AvailabilitySheet'
import type { Player, PlayerPatch, PracticeRepository } from '../storage/types'
import { about, DETAIL_LENGTH } from './details'
import { AddPlayerForm } from './AddPlayerForm'
import { PasteRoster } from './PasteRoster'
import { readPhoto } from './photo'

function EditPlayer({ player, repository, onSaved, onClose }: { player: Player; repository: PracticeRepository; onSaved: () => void; onClose: () => void }) {
  const [name, setName] = useState(player.displayName)
  const [jersey, setJersey] = useState(player.jersey)
  const [details, setDetails] = useState({ position: player.position ?? '', height: player.height ?? '', year: player.year ?? '' })
  const [error, setError] = useState<string | null>(null)
  const save = async (patch: PlayerPatch, close = true) => {
    try {
      await repository.updatePlayer(player.id, patch)
      setError(null)
      onSaved()
      if (close) onClose()
    } catch (e) {
      setError(message(e))
    }
  }
  return (
    <Sheet title="Edit player" onClose={onClose}>
      <form className="stack" onSubmit={(e) => { e.preventDefault(); void save({ displayName: name, jersey: jersey.trim(), ...details }) }}>
        <div className="photo-row">
          <Face photo={player.photo} number={player.jersey} label={player.displayName} />
          <label className="file">{player.photo ? 'Change photo' : 'Add a photo'}
            <input type="file" accept="image/*" aria-label={`Photo of ${player.displayName}`} onChange={async (e) => {
              const file = e.target.files?.[0]
              e.target.value = ''
              if (!file) return
              try {
                await save({ photo: await readPhoto(file) }, false)
              } catch (x) {
                setError(message(x))
              }
            }} />
          </label>
        </div>
        <div className="two">
          <label className="narrow">Jersey<input value={jersey} onChange={(e) => setJersey(e.target.value)} maxLength={3} inputMode="numeric" autoComplete="off" /></label>
          <label>Name<input value={name} onChange={(e) => setName(e.target.value)} maxLength={40} autoComplete="off" /></label>
        </div>
        <div className="three">
          {([['position', 'Position'], ['height', 'Height'], ['year', 'Class']] as const).map(([key, label]) => (
            <label key={key}>{label}<input value={details[key]} onChange={(e) => setDetails({ ...details, [key]: e.target.value })} maxLength={DETAIL_LENGTH} autoComplete="off" /></label>
          ))}
        </div>
        <p className="quiet">Renaming a player does not change drills already recorded.</p>
        {error && <p className="alert" role="alert">{error}</p>}
        <div className="actions">
          <button type="button" onClick={() => void save({ active: !player.active })}>{player.active ? 'Make inactive' : 'Make active'}</button>
          <button className="primary">Save</button>
        </div>
      </form>
    </Sheet>
  )
}

const number = (p: Player) => Number(p.jersey || 999)

/** Everyone can see the roster. Only admins can change it. */
export function RosterScreen({ repository }: { repository: PracticeRepository }) {
  const { canManage } = useTeam()
  const { data, error, reload } = useLoad(useCallback(async () => {
    const [list, availability] = await Promise.all([repository.listPlayers(), repository.listAvailability()])
    return { list, availability }
  }, [repository]))
  const [editing, setEditing] = useState<string | null>(null)
  const [adding, setAdding] = useState(false)
  const [marking, setMarking] = useState(false)
  useEffect(() => {
    addEventListener(TEAM_DATA_EVENT, reload)
    return () => removeEventListener(TEAM_DATA_EVENT, reload)
  }, [reload])
  const players = [...(data?.list ?? [])].sort((a, b) => Number(b.active) - Number(a.active) || number(a) - number(b) || a.displayName.localeCompare(b.displayName))
  const player = players.find((p) => p.id === editing)
  return (
    <Page title="Roster" narrow sub={data && `${players.filter((p) => p.active).length} active`}
      actions={<><button onClick={() => setMarking(true)}>Who can play</button>{canManage && <button className="dark" onClick={() => setAdding(true)}><Icon name="plus" />Add players</button>}</>}>
      {error && <p className="alert" role="alert">{error}</p>}
      <section className="panel listing" aria-label="Roster">
        {data?.list.length === 0 && <div className="empty"><h3>No players yet</h3><p>{canManage ? 'Add one player, or paste the whole roster.' : 'An admin can add the roster.'}</p></div>}
        <ul className="players">
          {players.map((p) => (
            <li key={p.id} className={p.active ? '' : 'inactive'}>
              <a className="who" href={`#/reports/${p.id}`}>
                <Face photo={p.photo} number={p.jersey} label={p.displayName} />
                <span><b>{p.displayName} <StatusTag status={data?.availability.find((a) => a.id === p.id)?.status} /></b><small>{about(p, 'No number')}</small></span>
              </a>
              {canManage && <button aria-label={`Edit ${p.displayName}`} onClick={() => setEditing(p.id)}><Icon name="edit" size={16} />Edit</button>}
            </li>
          ))}
        </ul>
      </section>
      {player && <EditPlayer key={player.id} player={player} repository={repository} onSaved={reload} onClose={() => setEditing(null)} />}
      {marking && data && <AvailabilitySheet repository={repository} players={players.filter((p) => p.active)} availability={data.availability} onSaved={reload} onClose={() => setMarking(false)} />}
      {adding && (
        <Sheet title="Add players" onClose={() => setAdding(false)}>
          <h3>One player</h3>
          <AddPlayerForm repository={repository} onAdded={reload} />
          <h3>A whole roster</h3>
          <PasteRoster repository={repository} onAdded={reload} />
        </Sheet>
      )}
    </Page>
  )
}
