import { useCallback, useState } from 'react'
import { message, useLoad } from '../app/hooks'
import { PageHead } from '../app/ui'
import { useTeam } from '../cloud/session'
import type { Player, PracticeRepository } from '../storage/types'
import { AddPlayerForm } from './AddPlayerForm'
import { PasteRoster } from './PasteRoster'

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
    <li className={`player-form${player.active ? '' : ' inactive'}`}>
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

export function RosterScreen({ repository }: { repository: PracticeRepository }) {
  const { canManage } = useTeam()
  const { data, error, reload } = useLoad(useCallback(() => repository.listPlayers(), [repository]))
  return (
    <>
      <PageHead title="Roster"><a href="#/">Practices</a></PageHead>
      <main className="page">
        {canManage && <><section>
          <h2>Add a player</h2>
          <AddPlayerForm repository={repository} onAdded={reload} />
        </section>
        <section>
          <h2>Add a whole roster</h2>
          <PasteRoster repository={repository} onAdded={reload} />
        </section></>}
        <section>
          <h2>Players</h2>
          {error && <p className="alert" role="alert">{error}</p>}
          {data?.length === 0 && <p>No players yet. Add your first player above.</p>}
          <ul className="players">
            {!canManage && data?.filter((p) => p.active).map((p) => <li key={p.id}><b className="number">{p.jersey}</b> {p.displayName}</li>)}
            {canManage && data?.map((p) => <PlayerRow key={p.id} player={p} repository={repository} onChange={reload} />)}
          </ul>
          <p className="quiet">{!canManage && 'Ask an admin to change the roster. '}Renaming a player does not change drills already recorded.</p>
        </section>
      </main>
    </>
  )
}
