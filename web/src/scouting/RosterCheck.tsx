import { useMemo, useState } from 'react'
import { message } from '../app/hooks'
import { Icon } from '../app/Icon'
import { Sheet } from '../app/ui'
import { fmtEff, fmtPct } from './insights'
import { compareRoster, parseOpponentRoster, type RosterChange } from './opponentRoster'
import type { OpponentPlayer, OpponentRoster, ScoutedPlayer, ScoutingReport } from './types'

const college = (r: ScoutingReport) => r.teamName.replace(/\s*Men[’']s$/i, '')
const details = (p: OpponentPlayer) => [p.position, p.height, p.year].filter(Boolean).join(' · ') || 'No details listed'

/** The one number that says how much they will be missed. */
function role(p: ScoutedPlayer): string {
  if (p.role === 'SETTERS') return `Setter, ${p.setsPlayed} sets`
  if (p.role === 'LIBEROS' || p.reception.attempts > p.attack.attempts) return `${p.reception.attempts} passes, ${fmtPct(p.reception.goodPassPct)} good`
  return `${p.attack.attempts} swings, ${fmtEff(p.attack.eff)}`
}

function PasteSheet({ report, shared, onSave, onClose }: {
  report: ScoutingReport; shared: boolean; onSave: (roster: Omit<OpponentRoster, 'savedAt'>) => Promise<void>; onClose: () => void
}) {
  const [text, setText] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const found = useMemo(() => parseOpponentRoster(text), [text])
  const change = useMemo(() => compareRoster(report.players, found), [report.players, found])
  const count = found.players.length
  const save = async () => {
    setBusy(true)
    try {
      await onSave(found)
      onClose()
    } catch (e) {
      setError(message(e))
      setBusy(false)
    }
  }
  return (
    <Sheet title={`${college(report)} roster`} onClose={onClose}>
      <div className="stack">
        <p>Open the roster page on {college(report)}’s athletics website. Select everything, copy it, and paste it here.{shared && ' All staff will see the result.'}</p>
        <label>Roster page<textarea value={text} onChange={(e) => { setText(e.target.value); setError(null) }} /></label>
        {text.trim() && count === 0 && <p className="alert" role="alert">No players found. Copy the whole page, not just one part of it.</p>}
        {count > 0 && change.back.length === 0 && <p className="alert" role="alert">None of these {count} players are in the report. Check that this is {college(report)}’s page.</p>}
        {count > 0 && change.back.length > 0 && (
          <p role="status">{found.season && `${found.season} roster. `}Found {count} players: {change.back.length} back, {change.fresh.length} new. {change.gone.length} from the report {change.gone.length === 1 ? 'is' : 'are'} gone.</p>
        )}
        {error && <p className="alert" role="alert">{error}</p>}
        <div className="actions">
          <button type="button" onClick={onClose}>Cancel</button>
          <button type="button" className="primary" disabled={busy || change.back.length === 0} onClick={() => void save()}>Save roster</button>
        </div>
      </div>
    </Sheet>
  )
}

const Group = ({ title, tone, children }: { title: string; tone: string; children: React.ReactNode }) => (
  <div className={`scout-roster-group ${tone}`}><h4>{title}</h4>{children}</div>
)

/** Who left, who is new and who is back, since the matches in the report. */
export function RosterCheck({ report, change, shared, onSave }: {
  report: ScoutingReport; change: RosterChange | null; shared: boolean; onSave: (roster: Omit<OpponentRoster, 'savedAt'>) => Promise<void>
}) {
  const [pasting, setPasting] = useState(false)
  const { roster } = report
  return (
    <section className={`panel scout-section span-2${change ? '' : ' no-print'}`} aria-label="Roster changes">
      <div className="scout-sec-head">
        <h3>{roster?.season ? `${roster.season} Roster` : 'Roster'}: Gone, New and Back</h3>
        <button type="button" className={change ? 'link no-print' : ''} onClick={() => setPasting(true)}>{!change && <Icon name="plus" />}{change ? 'Update roster' : 'Add their roster'}</button>
      </div>
      {!change && <p className="quiet">The report only knows who played in those matches. Add {college(report)}’s current roster to see who left, who is new, and everyone’s height and year.</p>}
      {change && roster && (
        <>
          <div className="scout-roster">
            <Group title={`Gone (${change.gone.length})`} tone="gone">
              {change.gone.length === 0 ? <p className="quiet">Nobody from the report left.</p> : (
                <ul>{change.gone.map((p) => <li key={p.id}><b>#{p.jersey} {p.name}</b><span>{role(p)}</span></li>)}</ul>
              )}
            </Group>
            <Group title={`New (${change.fresh.length})`} tone="new">
              {change.fresh.length === 0 ? <p className="quiet">Nobody new.</p> : (
                <ul>{change.fresh.map((p) => <li key={`${p.jersey} ${p.name}`}><b>#{p.jersey} {p.name}</b><span>{details(p)}</span></li>)}</ul>
              )}
            </Group>
            <Group title={`Back (${change.back.length})`} tone="back">
              <ul>{change.back.map(({ player, now }) => (
                <li key={player.id}><b>#{now.jersey} {now.name}</b><span>{details(now)}{now.jersey !== player.jersey && ` · was #${player.jersey}`}</span></li>
              ))}</ul>
            </Group>
          </div>
          <p className="quiet">Roster added {new Date(roster.savedAt).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' })}. New means not in the report, so they may have been on the team without playing. The game plan leaves out players who are gone.</p>
        </>
      )}
      {pasting && <PasteSheet report={report} shared={shared} onSave={onSave} onClose={() => setPasting(false)} />}
    </section>
  )
}
