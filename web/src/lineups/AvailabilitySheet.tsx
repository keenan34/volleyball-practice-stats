import { useState } from 'react'
import { message } from '../app/hooks'
import { Face, Sheet } from '../app/ui'
import type { Availability, AvailabilityStatus, Player, PracticeRepository } from '../storage/types'

export const STATUS_LABEL: Record<AvailabilityStatus, string> = { out: 'Out', limited: 'Limited' }
export const StatusTag = ({ status }: { status: AvailabilityStatus | null | undefined }) =>
  status ? <span className={`status-tag ${status}`}>{STATUS_LABEL[status]}</span> : null

const OPTIONS: { value: AvailabilityStatus | null; label: string }[] = [{ value: null, label: 'Can play' }, { value: 'limited', label: 'Limited' }, { value: 'out', label: 'Out' }]

/** Everyone on staff can use this. Only the status is kept, never a reason. */
export function AvailabilitySheet({ repository, players, availability, onSaved, onClose }: {
  repository: PracticeRepository; players: readonly Pick<Player, 'id' | 'displayName' | 'jersey' | 'photo'>[]; availability: readonly Availability[]
  onSaved: () => void; onClose: () => void
}) {
  const [error, setError] = useState<string | null>(null)
  const now = new Map(availability.map((a) => [a.id, a]))
  const set = async (id: string, status: AvailabilityStatus | null) => {
    try {
      await repository.setAvailability(id, status)
      setError(null)
      onSaved()
    } catch (e) {
      setError(message(e))
    }
  }
  return (
    <Sheet title="Who can play" onClose={onClose}>
      <p className="quiet">Out players are never suggested. Limited players are only suggested if you ask. Do not write medical details anywhere in the app.</p>
      {error && <p className="alert" role="alert">{error}</p>}
      <ul className="who-can-play">
        {players.map((p) => {
          const status = now.get(p.id)
          return (
            <li key={p.id}>
              <Face photo={p.photo} number={p.jersey} label={p.displayName} />
              <span><b>{p.displayName}</b>{status && <small>Since {new Date(status.since).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}</small>}</span>
              <div className="segments" role="group" aria-label={p.displayName}>
                {OPTIONS.map((o) => <button key={o.label} type="button" aria-pressed={(status?.status ?? null) === o.value} onClick={() => void set(p.id, o.value)}>{o.label}</button>)}
              </div>
            </li>
          )
        })}
      </ul>
    </Sheet>
  )
}
