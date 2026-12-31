import { useCallback } from 'react'
import { BringScreen } from '../cloud/BringScreen'
import { useTeam } from '../cloud/session'
import { TeamScreen } from '../cloud/TeamScreen'
import { LineupScreen } from '../lineups/LineupScreen'
import { ImportScreen } from '../importing/ImportScreen'
import { LiveScreen } from '../practice/LiveScreen'
import { NewDrillScreen } from '../practice/NewDrillScreen'
import { PracticesScreen } from '../practice/PracticesScreen'
import { ReviewScreen } from '../practice/ReviewScreen'
import { CompareScreen } from '../reports/CompareScreen'
import { PlayerScreen } from '../reports/PlayerScreen'
import { ReportScreen } from '../reports/ReportScreen'
import { VIEWS } from '../reports/stats'
import { RosterScreen } from '../roster/RosterScreen'
import { ScoutingScreen } from '../scouting/ScoutingScreen'
import { SlidesScreen } from '../slides/SlidesScreen'
import type { DexiePracticeRepository } from '../storage/dexieRepository'
import type { Team } from '../storage/types'
import { BackupScreen } from './BackupScreen'
import { useAppShell, useLoad, useRoute, type Route } from './hooks'
import { Shell } from './Shell'
import { Page } from './ui'

function Screen({ repository, route, team }: { repository: DexiePracticeRepository; route: Exclude<Route, { screen: 'live' }>; team: Team }) {
  const { member, canManage } = useTeam()
  switch (route.screen) {
    case 'practices': return <PracticesScreen repository={repository} />
    case 'roster': return <RosterScreen repository={repository} />
    case 'lineups': return <LineupScreen repository={repository} />
    case 'scouting': return <ScoutingScreen repository={repository} />
    case 'team': return <TeamScreen repository={repository} />
    case 'slides': return <SlidesScreen />
    case 'backup': return <BackupScreen repository={repository} />
    case 'bring': return member && <BringScreen repository={repository} />
    case 'import': return canManage ? <ImportScreen repository={repository} /> : <Page title="Import Excel" narrow><p>Only an admin can import the workbook.</p></Page>
    case 'new': return <NewDrillScreen key="new" repository={repository} team={team} practiceId={null} />
    case 'new-drill': return <NewDrillScreen key={route.practiceId} repository={repository} team={team} practiceId={route.practiceId} />
    case 'review': return <ReviewScreen key={route.practiceId} repository={repository} practiceId={route.practiceId} />
    case 'reports': {
      if (route.playerId) return <PlayerScreen key={route.playerId} repository={repository} playerId={route.playerId} query={route.query} />
      // #/reports?view=attacking and so on. Without a view it is the passing report, as earlier links expect.
      const asked = new URLSearchParams(route.query).get('view')
      if (asked === 'compare') return <CompareScreen repository={repository} query={route.query} />
      return <ReportScreen repository={repository} query={route.query} view={VIEWS.find((v) => v.view === asked)?.view ?? 'passing'} />
    }
  }
}

export function App({ repository }: { repository: DexiePracticeRepository }) {
  const route = useRoute()
  const shell = useAppShell()
  const { data: team, error } = useLoad(useCallback(() => repository.initialize(), [repository]))
  if (error) {
    return (
      <Page title="This device’s storage could not be opened" narrow>
        <p className="alert" role="alert">{error}</p>
        <p>Close other tabs of this app, leave private browsing, then reload. Do not clear website data.</p>
        <div><button className="primary" onClick={() => location.reload()}>Reload</button></div>
      </Page>
    )
  }
  if (!team) return <main className="page"><p className="opening">Opening saved practices…</p></main>
  if (route.screen === 'live') {
    return <LiveScreen key={`${route.practiceId}/${route.drillId}`} repository={repository} practiceId={route.practiceId} drillId={route.drillId} showLog={route.showLog} />
  }
  return (
    <Shell repository={repository} route={route} offline={shell.offline} update={shell.updateReady ? shell.applyUpdate : null}>
      <Screen repository={repository} route={route} team={team} />
    </Shell>
  )
}
