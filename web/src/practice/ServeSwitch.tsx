import { SERVE_LABEL, SERVE_TYPES, type ServeType } from '../scoring/scoring'

export function ServeSwitch({
  value, onChange, label = 'Serve type',
}: { value: ServeType | null; onChange: (value: ServeType) => void; label?: string }) {
  return (
    <div className="serve-switch" role="group" aria-label={label}>
      {SERVE_TYPES.map((type) => (
        <button type="button" key={type} aria-pressed={value === type} onClick={() => onChange(type)}>
          {SERVE_LABEL[type]}
        </button>
      ))}
    </div>
  )
}
