import { useCallback, useMemo } from 'react'
import { useLoad } from '../app/hooks'
import { DEFAULT_SETTINGS, type PracticeRepository } from '../storage/types'
import { buildSessions, filterSessions, passerRows, readFilter } from './passing'

/** Loads everything once, then applies the filters held in the address. */
export function useReport(repository: PracticeRepository, query: string) {
  const load = useCallback(async () => {
    const [team, players, bundles, history] = await Promise.all([
      repository.initialize(), repository.listPlayers(), repository.listBundles(), repository.getHistory(),
    ])
    return {
      settings: team.settings ?? DEFAULT_SETTINGS, players, bundles,
      sessions: buildSessions(bundles, history, players),
      drafts: bundles.filter((b) => b.practice.status === 'draft').length,
    }
  }, [repository])
  const { data, error, reload } = useLoad(load)
  const filter = useMemo(() => readFilter(query), [query])
  const report = useMemo(() => {
    if (!data) return null
    const chosen = filterSessions(data.sessions, filter)
    return { ...data, chosen, rows: passerRows(chosen) }
  }, [data, filter])
  return { filter, report, error, reload }
}
