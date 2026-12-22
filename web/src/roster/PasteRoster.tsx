import { useState } from 'react'
import { message } from '../app/hooks'
import type { PracticeRepository } from '../storage/types'
import { parseRoster } from './parseRoster'

export function PasteRoster({ repository, onAdded }: { repository: PracticeRepository; onAdded: () => void }) {
  const [text, setText] = useState('')
  const [retire, setRetire] = useState(true)
  const [note, setNote] = useState<{ text: string; bad?: boolean } | null>(null)
  const found = parseRoster(text)
  const add = async () => {
    try {
      const added = await repository.addPlayers(found, retire)
      const skipped = found.length - added
      setNote({ text: `Added ${added} ${added === 1 ? 'player' : 'players'}.${skipped ? ` ${skipped} already on the roster.` : ''}` })
      setText('')
      onAdded()
    } catch (e) {
      setNote({ text: message(e), bad: true })
    }
  }
  return (
    <div className="stack">
      <p>Paste the roster page from the athletics website, or one player per line, such as “12 Player Name”.</p>
      <label>Roster text<textarea value={text} onChange={(e) => { setText(e.target.value); setNote(null) }} /></label>
      {text.trim() && found.length === 0 && <p>No players found. Each line needs a number and a name.</p>}
      {found.length > 0 && (
        <>
          <p>{found.map((p) => `${p.jersey} ${p.displayName}`).join(', ')}</p>
          <label className="check">
            <input type="checkbox" checked={retire} onChange={(e) => setRetire(e.target.checked)} />
            Make the demo passers inactive
          </label>
          <button className="primary" onClick={add}>Add {found.length} {found.length === 1 ? 'player' : 'players'}</button>
        </>
      )}
      {note && <p className={note.bad ? 'alert' : 'note'} role={note.bad ? 'alert' : 'status'}>{note.text}</p>}
    </div>
  )
}
