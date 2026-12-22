import { useState, type FormEvent } from 'react'
import { message } from '../app/hooks'
import { SERVE_LABEL, SERVE_TYPES, type ServeType } from '../scoring/scoring'
import type { PracticeRepository, ReportSettings, Target } from '../storage/types'

export function TargetsForm({
  repository, settings, onSaved,
}: { repository: PracticeRepository; settings: ReportSettings; onSaved: () => void }) {
  const [values, setValues] = useState<Record<string, string>>(() => ({
    minReps: String(settings.minReps),
    ...Object.fromEntries(
      SERVE_TYPES.flatMap((s) => [
        [`${s}-low`, String(settings.targets[s]?.low ?? '')],
        [`${s}-strong`, String(settings.targets[s]?.strong ?? '')],
      ]),
    ),
  }))
  const [note, setNote] = useState<{ text: string; bad?: boolean } | null>(null)
  const field = (key: string) => ({
    value: values[key] ?? '',
    onChange: (e: { target: { value: string } }) => setValues({ ...values, [key]: e.target.value }),
    autoComplete: 'off',
  })
  // An empty box is not zero, so it stays invalid unless its pair is empty too.
  const number = (key: string) => (values[key]?.trim() ? Number(values[key]) : NaN)
  const submit = async (event: FormEvent) => {
    event.preventDefault()
    const targets: Partial<Record<ServeType, Target>> = {}
    for (const s of SERVE_TYPES) {
      if (values[`${s}-low`]?.trim() || values[`${s}-strong`]?.trim()) {
        targets[s] = { low: number(`${s}-low`), strong: number(`${s}-strong`) }
      }
    }
    try {
      await repository.saveSettings({ targets, minReps: number('minReps') })
      setNote({ text: 'Targets saved.' })
      onSaved()
    } catch (e) {
      setNote({ text: message(e), bad: true })
    }
  }
  return (
    <form className="targets" onSubmit={submit}>
      {SERVE_TYPES.map((s) => (
        <fieldset key={s}>
          <legend>{SERVE_LABEL[s]} average</legend>
          <label>Needs work below<input inputMode="decimal" {...field(`${s}-low`)} /></label>
          <label>Strong above<input inputMode="decimal" {...field(`${s}-strong`)} /></label>
        </fieldset>
      ))}
      <fieldset>
        <legend>Evidence</legend>
        <label>Fewest reps to rate a player<input inputMode="numeric" {...field('minReps')} /></label>
      </fieldset>
      <button className="primary" type="submit">Save targets</button>
      {note && <p className={note.bad ? 'alert' : 'note'} role={note.bad ? 'alert' : 'status'}>{note.text}</p>}
    </form>
  )
}
