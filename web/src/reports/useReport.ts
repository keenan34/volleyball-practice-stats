import { useCallback, useMemo } from 'react'
import { useLoad } from '../app/hooks'
import { DEFAULT_SETTINGS, type PracticeRepository } from '../storage/types'
import { filterPractices, passerRows, readFilter } from './passing'

/** Loads every practice once, then applies the filters held in the address. */
export function useReport(repository: PracticeRepository, query: string) {
  const load = useCallback(async () => {
    const [team, players, bundles] = await Promise.all([
      repository.initialize(), repository.listPlayers(), repository.listBundles(),
    ])
    return { settings: team.settings ?? DEFAULT_SETTINGS, players, bundles }
  }, [repository])
  const { data, error, reload } = useLoad(load)
  const filter = useMemo(() => readFilter(query), [query])
  const report = useMemo(() => {
    if (!data) return null
    const chosen = filterPractices(data.bundles, filter)
    return { ...data, chosen, rows: passerRows(chosen, data.players) }
  }, [data, filter])
  return { filter, report, error, reload }
}
