import { useCallback, useEffect } from 'react'
import { datePart, repCount } from '../app/format'
import { useLoad } from '../app/hooks'
import { Icon } from '../app/Icon'
import { Page } from '../app/ui'
import { TEAM_DATA_EVENT } from '../cloud/session'
import { scoreSessions, type Session } from '../reports/passing'
import { PracticeLane } from '../reports/PracticeLane'
import { useReport } from '../reports/useReport'
import type { PracticeListItem, PracticeRepository } from '../storage/types'

const Day = ({ date }: { date: string | null }) => date
  ? <time dateTime={date}><b>{datePart(date, { month: 'short', day: 'numeric' })}</b> <small>{datePart(date, { year: 'numeric' })}</small></time>
  : <span className="undated">No date</span>

const Draft = ({ item: { practice, drillNames, activeReps } }: { item: PracticeListItem }) => (
  <li><a className="practice draft" href={`#/practice/${practice.id}`}>
    <Day date={practice.localDate} />
    <span className="practice-name"><strong>{drillNames.join(', ')}</strong><small>{repCount(activeReps)} so far</small></span>
    <span className="go">Resume<Icon name="right" size={16} /></span>
  </a></li>
)

/** A finished practice, recorded here or on one day of the Excel sheet. */
function Finished({ session: s }: { session: Session }) {
  const m = { float: scoreSessions([s], { serveType: 'float' }), topspin: scoreSessions([s], { serveType: 'topspin' }) }
  return (
    <li><a className="practice" href={s.source === 'app' ? `#/practice/${s.id}/review` : `#/reports?practice=${s.id}`}>
      <Day date={s.localDate} />
      <span className="practice-name"><strong>{s.source === 'excel' ? 'From Excel' : s.title}</strong><small>{repCount(m.float.reps + m.topspin.reps)}</small></span>
      <PracticeLane m={m} />
      <span className="go">View report<Icon name="right" size={16} /></span>
    </a></li>
  )
}

export function PracticesScreen({ repository }: { repository: PracticeRepository }) {
  const { data, error, reload } = useLoad(useCallback(() => repository.listPractices(), [repository]))
  const { report } = useReport(repository, '')
  useEffect(() => {
    addEventListener(TEAM_DATA_EVENT, reload)
    return () => removeEventListener(TEAM_DATA_EVENT, reload)
  }, [reload])
  const drafts = data?.filter((i) => i.practice.status === 'draft') ?? []
  const finished = [...(report?.sessions ?? [])].reverse()
  return (
    <Page title="Practices" narrow actions={drafts.length > 0 && <a className="button" href="#/new"><Icon name="plus" />Start another practice</a>}>
      {error && <p className="alert" role="alert">{error}</p>}
      {drafts.length > 0 && (
        <section className="panel listing">
          <header><h2>In progress</h2></header>
          <ul>{drafts.map((i) => <Draft key={i.practice.id} item={i} />)}</ul>
        </section>
      )}
      <section className="panel listing">
        <header>
          <h2>Finished practices</h2>
          {finished.length > 0 && <p className="lane-key"><i className="dot float" />Float <i className="dot topspin" />Topspin, average from 0 to 3</p>}
        </header>
        {report && finished.length === 0 && <div className="empty"><h3>None yet</h3><p>Finish a practice and its report appears here.</p></div>}
        <ul>{finished.map((s) => <Finished key={s.id} session={s} />)}</ul>
      </section>
    </Page>
  )
}
