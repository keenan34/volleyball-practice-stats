import { useCallback } from 'react'
import { ImportScreen } from '../importing/ImportScreen'
import { LiveScreen } from '../practice/LiveScreen'
import { NewDrillScreen } from '../practice/NewDrillScreen'
import { ReviewScreen } from '../practice/ReviewScreen'
import { PlayerScreen } from '../reports/PlayerScreen'
import { CompareScreen } from '../reports/CompareScreen'
import { PlayersScreen } from '../reports/PlayersScreen'
import { ReportScreen } from '../reports/ReportScreen'
import { VIEWS, type StatView } from '../reports/stats'
import { StatsScreen } from '../reports/StatsScreen'
import { BringScreen } from '../cloud/BringScreen'
import { useTeam } from '../cloud/session'
import { TeamScreen } from '../cloud/TeamScreen'
import type { DexiePracticeRepository } from '../storage/dexieRepository'
import { BackupScreen } from './BackupScreen'
import { HomeScreen } from './HomeScreen'
import { useAppShell, useLoad, useRoute } from './hooks'

export function App({ repository }: { repository: DexiePracticeRepository }) {
  const route = useRoute()
  const shell = useAppShell()
  const { member, version, canManage } = useTeam()
  // #/reports?view=attacking and so on. Anything else is the passing report.
  const asked = route.screen === 'reports' && !route.playerId ? new URLSearchParams(route.query).get('view') : null
  const showPlayers = asked === 'players'
  const showCompare = asked === 'compare'
  const statView = VIEWS.some((v) => v.view === asked) && asked !== 'passing' && !showPlayers ? (asked as StatView) : null
  const { data: team, error } = useLoad(useCallback(() => repository.initialize(), [repository]))

  if (error) {
    return (
      <main className="page">
        <h1>This device’s storage could not be opened</h1>
        <p className="alert" role="alert">{error}</p>
        <p>Close other tabs of this app, leave private browsing, then reload. Do not clear website data.</p>
        <button className="primary" onClick={() => location.reload()}>Reload</button>
      </main>
    )
  }
  if (!team) return <main className="page"><p>Opening saved practices…</p></main>

  return (
    <>
      {shell.updateReady && route.screen !== 'live' && (
        <div className="update" role="status">
          <span>A new version is ready. Saved practices are kept.</span>
          <button onClick={shell.applyUpdate}>Update now</button>
        </div>
      )}
      {route.screen === 'home' && <HomeScreen key={version} repository={repository} offline={shell.offline} />}
      {route.screen === 'team' && <TeamScreen repository={repository} />}
      {route.screen === 'bring' && member && <BringScreen repository={repository} />}
      {route.screen === 'import' && canManage && <ImportScreen repository={repository} />}
      {route.screen === 'backup' && <BackupScreen repository={repository} />}
      {showCompare && route.screen === 'reports' && <CompareScreen repository={repository} query={route.query} />}
      {showPlayers && <PlayersScreen repository={repository} />}
      {statView && <StatsScreen key={statView} repository={repository} view={statView} />}
      {route.screen === 'reports' && !statView && !showPlayers && !showCompare &&
        (route.playerId ? (
          <PlayerScreen key={route.playerId} repository={repository} playerId={route.playerId} query={route.query} />
        ) : (
          <ReportScreen repository={repository} query={route.query} />
        ))}
      {route.screen === 'new' && <NewDrillScreen key="new" repository={repository} team={team} practiceId={null} />}
      {route.screen === 'new-drill' && (
        <NewDrillScreen key={route.practiceId} repository={repository} team={team} practiceId={route.practiceId} />
      )}
      {route.screen === 'live' && (
        <LiveScreen
          key={`${route.practiceId}/${route.drillId}`}
          repository={repository}
          practiceId={route.practiceId}
          drillId={route.drillId}
          showLog={route.showLog}
        />
      )}
      {route.screen === 'review' && (
        <ReviewScreen key={route.practiceId} repository={repository} practiceId={route.practiceId} />
      )}
    </>
  )
}
