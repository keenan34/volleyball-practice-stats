import { useState, type FormEvent } from 'react'
import { message } from '../app/hooks'
import type { Player, PracticeRepository } from '../storage/types'

export function AddPlayerForm({
  repository, onAdded,
}: { repository: PracticeRepository; onAdded: (player: Player) => void }) {
  const [displayName, setDisplayName] = useState('')
  const [jersey, setJersey] = useState('')
  const [error, setError] = useState<string | null>(null)
  const submit = async (event: FormEvent) => {
    event.preventDefault()
    try {
      const player = await repository.addPlayer({ displayName, jersey })
      setDisplayName('')
      setJersey('')
      setError(null)
      onAdded(player)
    } catch (e) {
      setError(message(e))
    }
  }
  return (
    <form className="player-form" onSubmit={submit}>
      <label className="narrow">Jersey
        <input value={jersey} onChange={(e) => setJersey(e.target.value)} maxLength={3} inputMode="numeric" autoComplete="off" />
      </label>
      <label>Player name
        <input value={displayName} onChange={(e) => setDisplayName(e.target.value)} maxLength={40} autoComplete="off" />
      </label>
      <button type="submit">Add player</button>
      {error && <p className="alert" role="alert">{error}</p>}
    </form>
  )
}
