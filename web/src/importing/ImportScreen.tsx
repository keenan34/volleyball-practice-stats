import { useCallback, useMemo, useState, type ChangeEvent } from 'react'
import { message, useLoad } from '../app/hooks'
import { Confirm, Note, Page, type Said } from '../app/ui'
import type { Player, PracticeRepository, StatKind } from '../storage/types'
import {
  buildHistory, duplicates, matchJersey, matchName, misfits, readPassing, sum, type Matches, type PassingWorkbook,
} from './passing'
import { addSince } from './since'
import { readWorkbook } from './xlsx'

interface Opened {
  fileName: string
  book: PassingWorkbook
  matches: Matches
}

const total = (h: { reps: unknown[]; counts: Parameters<typeof sum>[0][] }) =>
  h.reps.length + h.counts.reduce((n, c) => n + sum(c), 0)

function statText(stats: { kind: StatKind; total: number }[]): string {
  const sumOf = (kind: StatKind) => stats.filter((s) => s.kind === kind).reduce((n, s) => n + s.total, 0).toLocaleString('en-US')
  const players = stats.filter((s) => s.kind === 'short-court').length
  return `Also ${sumOf('attack')} attacks, ${sumOf('serve')} serves and short court records for ${players} players.`
}

/** What one date gains, leaving out anything with nothing new. */
function addedText({ passing, stats }: { passing: number; stats: { kind: StatKind; total: number }[] }): string {
  const sumOf = (kind: StatKind) => stats.filter((s) => s.kind === kind).reduce((n, s) => n + s.total, 0)
  const parts = ([[passing, 'passing reps'], [sumOf('attack'), 'attacks'], [sumOf('serve'), 'serves'], [sumOf('short-court'), 'short court results']] as const)
    .flatMap(([n, name]) => (n > 0 ? [`${n.toLocaleString('en-US')} ${name}`] : []))
  return parts.length ? `This date will have ${parts.join(', ')}. Everything imported before stays where it was.`
    : 'Nothing in this workbook is new since the last import, so this date will have nothing.'
}

function MatchList({
  title, map, players, onChange,
}: { title: string; map: Record<string, string | null>; players: Player[]; onChange: (map: Record<string, string | null>) => void }) {
  return (
    <div className="matches" role="group" aria-label={title}>
      {Object.entries(map).map(([key, value]) => (
        <label key={key}>{key}
          <select aria-label={key} value={value ?? ''} onChange={(e) => onChange({ ...map, [key]: e.target.value || null })}>
            <option value="">Leave out</option>
            {players.map((p) => <option key={p.id} value={p.id}>{p.jersey} {p.displayName}</option>)}
          </select>
        </label>
      ))}
    </div>
  )
}

export function ImportScreen({ repository }: { repository: PracticeRepository }) {
  const { data, error, reload } = useLoad(
    useCallback(async () => ({ players: await repository.listPlayers(), history: await repository.getHistory() }), [repository]),
  )
  const [opened, setOpened] = useState<Opened | null>(null)
  const [separate, setSeparate] = useState(false)
  const [undatedDate, setUndatedDate] = useState('')
  const [note, setNote] = useState<Said>(null)
  const [removing, setRemoving] = useState(false)
  const players = (data?.players ?? []).filter((p) => p.active)

  const choose = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    event.target.value = ''
    setOpened(null)
    setNote(null)
    if (!file) return
    try {
      const book = readPassing(readWorkbook(new Uint8Array(await file.arrayBuffer())))
      // Read here, because a file can be chosen before the screen has loaded the roster.
      const roster = (await repository.listPlayers()).filter((p) => p.active)
      const names = [...new Set([...book.totals, ...book.stats].map((t) => t.name))]
      const jerseys = [...new Set(book.grades.map((g) => g.jersey))]
      setSeparate(false)
      setUndatedDate('')
      setOpened({
        fileName: file.name,
        book,
        matches: {
          names: Object.fromEntries(names.map((n) => [n, matchName(n, roster)])),
          jerseys: Object.fromEntries(jerseys.map((j) => [j, matchJersey(j, roster)])),
        },
      })
    } catch (e) {
      setNote({ text: message(e), bad: true })
    }
  }

  const plan = useMemo(() => {
    // Without the last import, everything would look new.
    if (!opened || !data) return null
    const { book, matches, fileName } = opened
    if (duplicates(book, matches)) return { problem: 'Two names or two numbers are matched to the same player.' }
    const bad = misfits(book, matches)
    const included = !separate && bad.length === 0
    const assignDate = /^\d{4}-\d{2}-\d{2}$/.test(undatedDate) ? undatedDate : null
    const before = data.history
    if (!before) return { bad, included, history: buildHistory(book, matches, fileName, included, assignDate), unsplit: [], added: null }
    const { history, unsplit } = addSince(buildHistory(book, matches, fileName, included), before, assignDate)
    const on = <T extends { localDate?: string | null }>(list: T[]) => list.filter((r) => r.localDate === assignDate)
    const added = assignDate ? { passing: total({ reps: on(history.reps), counts: on(history.counts) }), stats: on(history.stats) } : null
    return { bad, included, history, unsplit, added }
  }, [opened, separate, undatedDate, data])

  const save = async () => {
    if (!plan?.history) return
    try {
      await repository.saveHistory(plan.history)
      setNote({ text: `Imported ${total(plan.history).toLocaleString('en-US')} reps. Open Analytics to see them.` })
      setOpened(null)
      reload()
    } catch (e) {
      setNote({ text: `Import failed. Nothing was changed. ${message(e)}`, bad: true })
    }
  }
  const remove = async () => {
    setRemoving(false)
    try {
      await repository.removeHistory()
      setNote({ text: 'Excel history removed. Practices recorded in the app are unchanged.' })
      reload()
    } catch (e) {
      setNote({ text: message(e), bad: true })
    }
  }
  const set = (patch: Partial<Matches>) => opened && setOpened({ ...opened, matches: { ...opened.matches, ...patch } })
  const left = opened && [...Object.entries(opened.matches.names), ...Object.entries(opened.matches.jerseys)].filter(([, id]) => !id).map(([k]) => k)

  return (
    <Page title="Import Excel" narrow>
        <Note note={note} error={error} />
        {data?.history && (
          <section className="panel card">
            <h2>Already imported</h2>
            <p>
              <strong>{total(data.history).toLocaleString('en-US')} reps</strong> from {data.history.batch.fileName}. Importing again
              updates the totals, so nothing is counted twice, and keeps dates you gave earlier imports.
            </p>
            {data.history.stats.length > 0 && <p>{statText(data.history.stats)}</p>}
            <button onClick={() => setRemoving(true)}>Remove Excel history</button>
          </section>
        )}
        <section className="panel card">
          <h2>Choose the workbook</h2>
          <p>
            Reads passing, attacking, serving and short court totals. The file is read on this device and never
            uploaded. Add your <a href="#/roster">roster</a> first so names can be matched.
          </p>
          <label className="file">Choose Excel file<input type="file" accept=".xlsx" onChange={choose} /></label>
        </section>
        {opened && (
          <>
            <section className="panel card">
              <h2>Check the names</h2>
              <MatchList title="Names in the workbook" map={opened.matches.names} players={players} onChange={(names) => set({ names })} />
              {Object.keys(opened.matches.jerseys).length > 0 && (
                <>
                  <h3>Numbers in Stat Pass Old</h3>
                  <MatchList title="Numbers in Stat Pass Old" map={opened.matches.jerseys} players={players} onChange={(jerseys) => set({ jerseys })} />
                </>
              )}
              {left && left.length > 0 && <p className="alert" role="alert">Not matched, so left out: {left.join(', ')}.</p>}
            </section>
            {plan && (
              <section className="panel card">
                <h2>Ready to import</h2>
                {plan.problem ? <p className="alert" role="alert">{plan.problem}</p> : plan.history && (
                  <>
                    {opened.book.grades.length > 0 && (
                      <>
                        <p>
                          {plan.bad!.length === 0
                            ? 'Every count in the old tab fits inside the Stat Pass totals, so Stat Pass appears to include it. Those reps are counted once.'
                            : `The old tab does not fit inside the Stat Pass totals for ${plan.bad!.join(', ')}. Check the names above. As matched, both tabs would be added together.`}
                        </p>
                        {plan.bad!.length === 0 && (
                          <label className="check">
                            <input type="checkbox" checked={separate} onChange={(e) => setSeparate(e.target.checked)} />
                            They are separate reps, so add both tabs together
                          </label>
                        )}
                      </>
                    )}
                    {(() => {
                      const dated = plan.history.reps.filter((r) => r.localDate).length
                        + plan.history.counts.filter((c) => c.localDate).reduce((n, c) => n + sum(c), 0)
                      const without = total(plan.history) - dated
                      return (
                        <>
                          <p data-testid="plan">
                            {dated.toLocaleString('en-US')} passing reps with dates and {without.toLocaleString('en-US')} without.
                          </p>
                          {(without > 0 || plan.history.stats.length > 0 || undatedDate !== '') && (
                            <label className="import-date">
                              Date for undated stats &amp; reps (optional)
                              <input type="date" value={undatedDate} onChange={(e) => setUndatedDate(e.target.value)} />
                            </label>
                          )}
                          {data?.history && !plan.added && <p className="quiet">With a date, only what is new since the last import goes on it.</p>}
                          {plan.added && <p data-testid="added">{addedText(plan.added)}</p>}
                          {plan.unsplit!.length > 0 && (
                            <p className="alert" role="alert">
                              Some totals are lower than the last import for {plan.unsplit!.map((id) => players.find((p) => p.id === id)?.displayName ?? 'Unknown player').join(', ')}.
                              Those are saved as season totals without a date.
                            </p>
                          )}
                        </>
                      )
                    })()}
                    {plan.history.stats.length > 0 && <p data-testid="stats-plan">{statText(plan.history.stats)}</p>}
                    {opened.book.issues.length > 0 && (
                      <>
                        <h3>Found in the sheet</h3>
                        <ul className="issues">{opened.book.issues.map((i) => <li key={i}>{i}</li>)}</ul>
                      </>
                    )}
                    <button className="primary" disabled={total(plan.history) === 0} onClick={save}>
                      Import {total(plan.history).toLocaleString('en-US')} reps{plan.history.stats.length > 0 && ' and other totals'}
                    </button>
                  </>
                )}
              </section>
            )}
          </>
        )}
      {removing && (
        <Confirm title="Remove Excel history?" action="Remove" onConfirm={remove} onCancel={() => setRemoving(false)}>
          <p>Practices recorded in the app stay. You can import the workbook again later.</p>
        </Confirm>
      )}
    </Page>
  )
}
