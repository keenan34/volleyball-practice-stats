import Dexie from 'dexie'
import { useCallback, useEffect, useMemo } from 'react'
import { useLoad } from '../app/hooks'
import { TEAM_DATA_EVENT } from '../cloud/session'
import { DEFAULT_SETTINGS, type PracticeRepository } from '../storage/types'
import { buildSessions, filterSessions, passerRows, readFilter } from './passing'

type Loaded = Awaited<ReturnType<typeof loadReport>>
let cache = new WeakMap<PracticeRepository, Loaded>()
let writes = 0
// Any saved change, in this tab or another, throws the remembered report away.
Dexie.on('storagemutated', () => {
  writes++
  cache = new WeakMap()
})

async function loadReport(repository: PracticeRepository) {
  const before = writes
  const [team, players, bundles, history, availability, lineups] = await Promise.all([
    repository.initialize(), repository.listPlayers(), repository.listBundles(), repository.getHistory(),
    repository.listAvailability(), repository.listLineups(),
  ])
  const loaded = {
    settings: team.settings ?? DEFAULT_SETTINGS, players, bundles, history, availability, lineups,
    sessions: buildSessions(bundles, history, players),
    drafts: bundles.filter((b) => b.practice.status === 'draft').length,
  }
  if (before === writes) cache.set(repository, loaded)
  return loaded
}

/** Loads everything once, then applies the filters held in the address. */
export function useReport(repository: PracticeRepository, query: string) {
  const { data: fresh, error, reload } = useLoad(useCallback(() => loadReport(repository), [repository]))
  // A report seen a moment ago shows at once, so players can slide from one screen to the next.
  const data = fresh ?? cache.get(repository)
  useEffect(() => {
    addEventListener(TEAM_DATA_EVENT, reload)
    return () => removeEventListener(TEAM_DATA_EVENT, reload)
  }, [reload])
  const filter = useMemo(() => readFilter(query), [query])
  const report = useMemo(() => {
    if (!data) return null
    const chosen = filterSessions(data.sessions, filter)
    return { ...data, chosen, rows: passerRows(chosen) }
  }, [data, filter])
  return { filter, report, error, reload }
}
