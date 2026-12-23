import { useState, type ChangeEvent } from 'react'
import { saveFile } from '../exports/saveFile'
import { backupFilename, parseBackup, serializeBackup } from '../storage/backup'
import { useTeam } from '../cloud/session'
import type { BackupData, PracticeRepository } from '../storage/types'
import { message } from './hooks'
import { markBackedUp } from './lastBackup'
import { Note, Page, type Said } from './ui'

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`

export function BackupScreen({ repository }: { repository: PracticeRepository }) {
  const { canManage } = useTeam()
  const [note, setNote] = useState<Said>(null)
  const [chosen, setChosen] = useState<{ exportedAt: string; data: BackupData } | null>(null)

  const save = async () => {
    try {
      const name = backupFilename()
      const result = await saveFile(name, serializeBackup(await repository.exportData()), 'application/json')
      if (result === 'cancelled') return setNote({ text: 'Backup cancelled. Nothing was saved.', bad: true })
      markBackedUp()
      setNote({ text: `Backup created: ${name}` })
    } catch (e) {
      setNote({ text: `Backup failed: ${message(e)}`, bad: true })
    }
  }
  const choose = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    event.target.value = ''
    setChosen(null)
    setNote(null)
    if (!file) return
    try {
      setChosen(parseBackup(await file.text()))
    } catch (e) {
      setNote({ text: message(e), bad: true })
    }
  }
  const restore = async () => {
    if (!chosen) return
    try {
      const { added, kept } = await repository.restoreData(chosen.data)
      setNote({
        text: `Added ${plural(added, 'practice')}.${kept ? ` ${plural(kept, 'practice')} already here and left unchanged.` : ''}`,
      })
      setChosen(null)
    } catch (e) {
      setNote({ text: `Restore failed. Nothing was changed. ${message(e)}`, bad: true })
    }
  }
  return (
    <Page title="Backup" narrow>
        <Note note={note} />
        <section className="panel card">
          <h2>Back up this device</h2>
          <p>
            Saves every practice, correction and player to one file. Keep it somewhere private, such as
            Files or a staff folder. It contains player names.
          </p>
          <button className="primary" onClick={save}>Back up everything</button>
        </section>
        {canManage && <section className="panel card">
          <h2>Restore from a backup</h2>
          <p>Adds practices that are missing from this device. Practices already here are never overwritten.</p>
          <label className="file">
            Choose backup file
            <input type="file" accept=".json,application/json" onChange={choose} />
          </label>
          {chosen && (
            <div className="restore" role="status">
              <p>
                Backup from <strong>{new Date(chosen.exportedAt).toLocaleString('en-US', { dateStyle: 'long', timeStyle: 'short' })}</strong>:{' '}
                {plural(chosen.data.practices.length, 'practice')},{' '}
                {plural(chosen.data.receptions.filter((r) => r.voidedAt === null).length, 'rep')} and{' '}
                {plural(chosen.data.players.length, 'player')}.
              </p>
              <button className="primary" onClick={restore}>Restore this backup</button>
            </div>
          )}
        </section>}
    </Page>
  )
}
