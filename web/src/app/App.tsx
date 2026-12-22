import { useCallback } from 'react'
import { LiveScreen } from '../practice/LiveScreen'
import { NewPracticeScreen } from '../practice/NewPracticeScreen'
import { ReviewScreen } from '../practice/ReviewScreen'
import { RosterScreen } from '../roster/RosterScreen'
import type { PracticeRepository } from '../storage/types'
import { HomeScreen } from './HomeScreen'
import { useAppShell, useLoad, useRoute } from './hooks'

export function App({ repository }: { repository: PracticeRepository }) {
  const route = useRoute()
  const shell = useAppShell()
  const { data: team, error } = useLoad(useCallback(() => repository.initialize(), [repository]))

  if (error) {
    return (
      <main className="page">
        <h1>This device’s storage could not be opened</h1>
        <p role="alert">{error}</p>
        <p>Close other tabs of this app, leave private browsing, then reload. Do not clear website data.</p>
        <button className="primary" onClick={() => location.reload()}>Reload</button>
      </main>
    )
  }
  if (!team) return <main className="page"><p>Opening saved practices…</p></main>

  return (
    <>
      {route.screen !== 'live' && (
        <div className="app-bar"><img src="/icon-192.png" alt="" />PRACTICE STATS</div>
      )}
      {shell.updateReady && route.screen !== 'live' && (
        <div className="notice" role="status">
          <span>A new version is ready. Saved practices are kept.</span>
          <button onClick={shell.applyUpdate}>Update now</button>
        </div>
      )}
      {route.screen === 'home' && <HomeScreen repository={repository} offline={shell.offline} />}
      {route.screen === 'roster' && <RosterScreen repository={repository} />}
      {route.screen === 'new' && <NewPracticeScreen repository={repository} team={team} />}
      {route.screen === 'live' && (
        <LiveScreen key={route.practiceId} repository={repository} practiceId={route.practiceId} />
      )}
      {route.screen === 'review' && (
        <ReviewScreen key={route.practiceId} repository={repository} practiceId={route.practiceId} />
      )}
    </>
  )
}
