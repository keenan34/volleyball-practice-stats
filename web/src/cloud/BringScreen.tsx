import { useCallback, useMemo, useState } from 'react'
import { formatDate, repCount } from '../app/HomeScreen'
import { message, useLoad } from '../app/hooks'
import { PageHead } from '../app/ui'
import { DexiePracticeRepository } from '../storage/dexieRepository'
import { bringPractices, localPractices } from './bring'
import { useTeam } from './session'

const SEEN = 'lfc-brought'
export const hideBringNotice = () => localStorage.setItem(SEEN, '1')

/** How many earlier practices to offer on the home screen. Zero once the user has decided. */
export async function practicesToBring(team: DexiePracticeRepository): Promise<number> {
  if (localStorage.getItem(SEEN)) return 0
  return (await localPractices(new DexiePracticeRepository(), team)).length
}

export function BringScreen({ repository }: { repository: DexiePracticeRepository }) {
  const { canManage, syncNow } = useTeam()
  const local = useMemo(() => new DexiePracticeRepository(), [])
  const { data, error, reload } = useLoad(useCallback(() => localPractices(local, repository), [local, repository]))
  const [picked, setPicked] = useState<Record<string, boolean>>({})
  const [note, setNote] = useState<{ text: string; bad?: boolean } | null>(null)
  const chosen = new Set(data?.filter((p) => picked[p.id] ?? !p.demo).map((p) => p.id))
  const add = async () => {
    try {
      const n = await bringPractices(local, repository, chosen, canManage)
      hideBringNotice()
      setNote({ text: `Added ${n} ${n === 1 ? 'practice' : 'practices'} to the team.` })
      reload()
      syncNow()
    } catch (e) {
      setNote({ text: `Nothing was added. ${message(e)}`, bad: true })
    }
  }
  return (
    <>
      <PageHead title="Add earlier practices"><a href="#/">Practices</a></PageHead>
      <main className="page">
        {(note || error) && <p className={error || note?.bad ? 'alert' : 'note'} role={error || note?.bad ? 'alert' : 'status'}>{error ?? note?.text}</p>}
        <section className="stack">
          <p>
            These were recorded on this device before you signed in. Choose the real ones to share with the
            team. Practices that used only demo passers start unticked. Your originals stay on this device.
          </p>
          {data?.length === 0 && <p>There are no more to add.</p>}
          {data?.map((p) => (
            <label className="check" key={p.id}>
              <input type="checkbox" checked={chosen.has(p.id)} onChange={(e) => setPicked({ ...picked, [p.id]: e.target.checked })} />
              {formatDate(p.localDate)}: {p.drillNames}, {repCount(p.reps)}{p.demo && ', demo passers'}
            </label>
          ))}
          {data && data.length > 0 && (
            <div className="actions">
              <button className="primary" disabled={chosen.size === 0} onClick={add}>Add {chosen.size} to the team</button>
              <button onClick={() => { hideBringNotice(); location.hash = '/' }}>Leave them here</button>
            </div>
          )}
        </section>
      </main>
    </>
  )
}
