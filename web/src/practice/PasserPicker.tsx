import { Icon } from '../app/Icon'
import { Face } from '../app/ui'
import { StatusTag } from '../lineups/AvailabilitySheet'
import type { AvailabilityStatus } from '../storage/types'

export interface Person { id: string; name: string; jersey: string; photo?: string; status?: AvailabilityStatus }

/** Everyone who could pass. Tap to add, tap again to take out. */
export const PasserPicker = ({ people, chosen, onToggle, keepOne = false }: {
  people: readonly Person[]; chosen: ReadonlySet<string>; onToggle: (id: string) => void
  /** A drill under way always has a passer. */
  keepOne?: boolean
}) => (
  <div className="picker" role="group" aria-label="Passers">
    {people.map((p) => {
      const on = chosen.has(p.id)
      return (
        <button key={p.id} type="button" aria-label={p.status ? `${p.name}, ${p.status}` : p.name} aria-pressed={on} disabled={keepOne && on && chosen.size === 1} onClick={() => onToggle(p.id)}>
          <Face photo={p.photo} number={p.jersey} label={p.name} /><span>{p.name} <StatusTag status={p.status} /></span>{on && <Icon name="check" size={16} />}
        </button>
      )
    })}
  </div>
)
