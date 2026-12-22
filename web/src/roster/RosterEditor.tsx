import { useCallback, useEffect, useState } from 'react'
import { message, useLoad } from '../app/hooks'
import { TEAM_DATA_EVENT } from '../cloud/session'
import { readPhoto } from './photo'
import type { Player, PlayerPatch, PracticeRepository } from '../storage/types'
import { AddPlayerForm } from './AddPlayerForm'
import { PasteRoster } from './PasteRoster'

function PlayerRow({
  player, repository, onChange,
}: { player: Player; repository: PracticeRepository; onChange: () => void }) {
  const [name, setName] = useState(player.displayName)
  const [jersey, setJersey] = useState(player.jersey)
  const [error, setError] = useState<string | null>(null)
  const save = async (patch: PlayerPatch) => {
    try {
      await repository.updatePlayer(player.id, patch)
      setError(null)
      onChange()
    } catch (e) {
      setError(message(e))
    }
  }
  const changed = name !== player.displayName || jersey !== player.jersey
  return (
    <li className={`player-form${player.active ? '' : ' inactive'}`}>
      <label className="photo-pick">
        {player.photo ? <img className="face" src={player.photo} alt="" /> : <span className="face">Photo</span>}
        <input
          type="file" accept="image/*" aria-label={`Photo of ${player.displayName}`}
          onChange={async (e) => {
            const file = e.target.files?.[0]
            e.target.value = ''
            if (!file) return
            try {
              await save({ photo: await readPhoto(file) })
            } catch (x) {
              setError(message(x))
            }
          }}
        />
      </label>
      <label className="narrow">Jersey
        <input className="number" value={jersey} onChange={(e) => setJersey(e.target.value)} maxLength={3} inputMode="numeric" autoComplete="off" />
      </label>
      <label>Name
        <input value={name} onChange={(e) => setName(e.target.value)} maxLength={40} autoComplete="off" />
      </label>
      {changed && <button className="primary" onClick={() => save({ displayName: name, jersey: jersey.trim() })}>Save</button>}
      <button onClick={() => save({ active: !player.active })}>{player.active ? 'Make inactive' : 'Make active'}</button>
      {error && <p className="alert" role="alert">{error}</p>}
    </li>
  )
}

/** Adding, renaming and retiring players. Lives on the Admin page. */
export function RosterEditor({ repository }: { repository: PracticeRepository }) {
  const { data, error, reload } = useLoad(useCallback(() => repository.listPlayers(), [repository]))
  useEffect(() => {
    addEventListener(TEAM_DATA_EVENT, reload)
    return () => removeEventListener(TEAM_DATA_EVENT, reload)
  }, [reload])
  return (
    <section aria-label="Roster">
      <h2>Roster</h2>
      {error && <p className="alert" role="alert">{error}</p>}
      {data?.length === 0 && <p>No players yet. Add your first player below.</p>}
      <ul className="players">
        {/* The key includes the saved values, so a change from another device shows here. */}
        {data?.sort((a, b) => Number(b.active) - Number(a.active)).map((p) => <PlayerRow key={`${p.id}/${p.displayName}/${p.jersey}`} player={p} repository={repository} onChange={reload} />)}
      </ul>
      <p className="quiet">Tap a photo to change it. Renaming a player does not change drills already recorded.</p>
      <h3>Add a player</h3>
      <AddPlayerForm repository={repository} onAdded={reload} />
      <h3>Add a whole roster</h3>
      <PasteRoster repository={repository} onAdded={reload} />
    </section>
  )
}
