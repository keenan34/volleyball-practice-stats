import { SERVE_LABEL, SERVE_TYPES, type ServeType } from '../scoring/scoring'

export function ServeSwitch({
  value, onChange,
}: { value: ServeType | null; onChange: (value: ServeType) => void }) {
  return (
    <div className="serve-switch" role="group" aria-label="Serve type">
      {SERVE_TYPES.map((type) => (
        <button type="button" key={type} aria-pressed={value === type} onClick={() => onChange(type)}>
          {value === type ? '✓ ' : ''}{SERVE_LABEL[type]}
        </button>
      ))}
    </div>
  )
}
