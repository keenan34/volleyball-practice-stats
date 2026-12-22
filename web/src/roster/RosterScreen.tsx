import { useCallback, useState } from 'react'
import { message, useLoad } from '../app/hooks'
import type { Player, PracticeRepository } from '../storage/types'
import { AddPlayerForm } from './AddPlayerForm'

function PlayerRow({
  player, repository, onChange,
}: { player: Player; repository: PracticeRepository; onChange: () => void }) {
  const [name, setName] = useState(player.displayName)
  const [jersey, setJersey] = useState(player.jersey)
  const [error, setError] = useState<string | null>(null)
  const save = async (patch: Partial<Pick<Player, 'displayName' | 'jersey' | 'active'>>) => {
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
    <li className={`card row${player.active ? '' : ' inactive'}`}>
      <label>Name
        <input value={name} onChange={(e) => setName(e.target.value)} maxLength={40} autoComplete="off" />
      </label>
      <label className="narrow">Jersey
        <input value={jersey} onChange={(e) => setJersey(e.target.value)} maxLength={3} inputMode="numeric" autoComplete="off" />
      </label>
      <button disabled={!changed} onClick={() => save({ displayName: name, jersey: jersey.trim() })}>Save</button>
      <button onClick={() => save({ active: !player.active })}>{player.active ? 'Make inactive' : 'Make active'}</button>
      {error && <p className="alert" role="alert">{error}</p>}
    </li>
  )
}

export function RosterScreen({ repository }: { repository: PracticeRepository }) {
  const { data, error, reload } = useLoad(useCallback(() => repository.listPlayers(), [repository]))
  return (
    <main className="page">
      <header className="page-head">
        <h1>Roster</h1>
        <nav><a className="button" href="#/">Back to practices</a></nav>
      </header>
      <AddPlayerForm repository={repository} onAdded={reload} />
      {error && <p className="alert" role="alert">{error}</p>}
      {data?.length === 0 && <p>No players yet. Add your first player above.</p>}
      <ul className="list">
        {data?.map((p) => <PlayerRow key={p.id} player={p} repository={repository} onChange={reload} />)}
      </ul>
      <p className="muted">Renaming a player does not change drills already recorded.</p>
    </main>
  )
}
