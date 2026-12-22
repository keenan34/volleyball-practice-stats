import { useCallback } from 'react'
import { ImportScreen } from '../importing/ImportScreen'
import { LiveScreen } from '../practice/LiveScreen'
import { NewDrillScreen } from '../practice/NewDrillScreen'
import { ReviewScreen } from '../practice/ReviewScreen'
import { PlayerScreen } from '../reports/PlayerScreen'
import { ReportScreen } from '../reports/ReportScreen'
import { RosterScreen } from '../roster/RosterScreen'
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
      {route.screen === 'roster' && <RosterScreen repository={repository} />}
      {route.screen === 'team' && <TeamScreen repository={repository} />}
      {route.screen === 'bring' && member && <BringScreen repository={repository} />}
      {route.screen === 'import' && canManage && <ImportScreen repository={repository} />}
      {route.screen === 'backup' && <BackupScreen repository={repository} />}
      {route.screen === 'reports' &&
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
