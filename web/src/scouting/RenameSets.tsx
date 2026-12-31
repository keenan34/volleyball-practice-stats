import { useState } from 'react'
import { message } from '../app/hooks'
import { Sheet } from '../app/ui'
import { SET_NAME_LENGTH, sharedName } from './setNames'

/** Lists every set call by its VolleyMetrics name, with a box for ours. */
export function RenameSets({ calls, names, shared, onSave, onClose }: {
  calls: readonly string[]
  names: ReadonlyMap<string, string>
  shared: boolean
  onSave: (changes: { id: string; name: string }[]) => Promise<void>
  onClose: () => void
}) {
  // Only what was typed here, so a name another coach saves meanwhile is left alone.
  const [typed, setTyped] = useState<Record<string, string>>({})
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const value = (call: string) => typed[call] ?? names.get(call) ?? ''

  const save = async () => {
    const twice = sharedName(calls.map((c) => value(c).trim() || c))
    if (twice) return setError(`Two set calls would be named ${twice}. Give each one its own name.`)
    setBusy(true)
    try {
      await onSave(Object.entries(typed).map(([id, name]) => ({ id, name })))
      onClose()
    } catch (e) {
      setError(message(e))
      setBusy(false)
    }
  }

  return (
    <Sheet title="Rename set calls" onClose={onClose}>
      <form onSubmit={(e) => { e.preventDefault(); void save() }}>
        <p>Type what your team calls each set. It applies to every college{shared ? ', for all staff' : ' on this device'}. Leave a box empty to keep the VolleyMetrics name.</p>
        <ul className="scout-renames">
          {calls.map((call) => (
            <li key={call}>
              <label>
                <span>{call}</span>
                <input type="text" value={value(call)} maxLength={SET_NAME_LENGTH} placeholder={call} autoComplete="off"
                  onChange={(e) => { setError(null); setTyped((t) => ({ ...t, [call]: e.target.value })) }} />
              </label>
            </li>
          ))}
        </ul>
        {error && <p className="alert" role="alert">{error}</p>}
        <div className="actions">
          <button type="button" onClick={onClose}>Cancel</button>
          <button type="submit" className="primary" disabled={busy}>Save names</button>
        </div>
      </form>
    </Sheet>
  )
}
