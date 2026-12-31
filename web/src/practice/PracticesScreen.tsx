import { useCallback, useEffect, useState } from 'react'
import { count, datePart, formatDate, repCount } from '../app/format'
import { message, useLoad } from '../app/hooks'
import { Icon } from '../app/Icon'
import { Confirm, Page } from '../app/ui'
import { TEAM_DATA_EVENT, useTeam } from '../cloud/session'
import { scoreSessions, type Session } from '../reports/passing'
import { PracticeLane } from '../reports/PracticeLane'
import { useReport } from '../reports/useReport'
import type { History, PracticeListItem, PracticeRepository, StatKind } from '../storage/types'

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

const dayName = (s: Session) => (s.localDate ? `the ${formatDate(s.localDate)} practice` : 'the Excel stats without a date')

/** A finished practice, recorded here or on one day of the Excel sheet. */
function Finished({ session: s, history, onDelete }: { session: Session; history: History | null; onDelete: ((what: string) => void) | null }) {
  const m = { float: scoreSessions([s], { serveType: 'float' }), topspin: scoreSessions([s], { serveType: 'topspin' }) }
  const passes = m.float.reps + m.topspin.reps
  const stats = s.source === 'excel' ? history?.stats.filter((x) => (x.localDate ?? null) === s.localDate) ?? [] : []
  const sumOf = (kind: StatKind) => stats.filter((x) => x.kind === kind).reduce((n, x) => n + x.total, 0)
  const [attacks, serves] = [sumOf('attack'), sumOf('serve')]
  const what = [(passes > 0 || stats.length === 0) && repCount(passes), attacks > 0 && count(attacks, 'attack'), serves > 0 && count(serves, 'serve'), sumOf('short-court') > 0 && 'short court'].filter(Boolean).join(', ')
  return (
    <li className={onDelete ? 'with-delete' : undefined}><a className="practice" href={s.source === 'app' ? `#/practice/${s.id}/review` : `#/reports?practice=${s.id}${stats.length > 0 ? '&view=players' : ''}`}>
      <Day date={s.localDate} />
      <span className="practice-name"><strong>{s.source === 'excel' ? 'From Excel' : s.title}</strong><small>{what}</small></span>
      <PracticeLane m={m} />
      <span className="go">View report<Icon name="right" size={16} /></span>
    </a>{onDelete && <button type="button" className="discard" aria-label={`Delete ${dayName(s)}`} onClick={() => onDelete(what)}>Delete</button>}</li>
  )
}

export function PracticesScreen({ repository }: { repository: PracticeRepository }) {
  const { data, error, reload } = useLoad(useCallback(() => repository.listPractices(), [repository]))
  const { report, reload: reloadReport } = useReport(repository, '')
  const { member, canManage, syncNow } = useTeam()
  const [deleting, setDeleting] = useState<{ session: Session; what: string } | null>(null)
  const [problem, setProblem] = useState<string | null>(null)
  const remove = async ({ source, id, localDate }: Session) => {
    setDeleting(null)
    setProblem(null)
    try {
      await (source === 'excel' ? repository.removeHistoryDay(localDate) : repository.deletePractice(id))
    } catch (e) {
      setProblem(`Could not delete. ${message(e)}`)
    }
    reload()
    reloadReport()
    syncNow()
  }
  useEffect(() => {
    addEventListener(TEAM_DATA_EVENT, reload)
    return () => removeEventListener(TEAM_DATA_EVENT, reload)
  }, [reload])
  const drafts = data?.filter((i) => i.practice.status === 'draft') ?? []
  const finished = (report?.sessions ?? []).filter((s) => s.localDate !== null)
  return (
    <Page title="Practices" narrow actions={drafts.length > 0 && <a className="button" href="#/new"><Icon name="plus" />Start another practice</a>}>
      {(problem ?? error) && <p className="alert" role="alert">{problem ?? error}</p>}
      {deleting && (
        <Confirm title={`Delete ${dayName(deleting.session)}?`} action="Delete" onCancel={() => setDeleting(null)} onConfirm={() => void remove(deleting.session)}>
          <p>This permanently deletes {deleting.what} {member ? 'for the whole team' : 'from this device'}. It cannot be undone.{deleting.session.source === 'excel' && ' Importing the workbook again will not bring it back.'}</p>
        </Confirm>
      )}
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
        <ul>{finished.map((s) => <Finished key={s.id} session={s} history={report?.history ?? null} onDelete={canManage ? (what) => setDeleting({ session: s, what }) : null} />)}</ul>
      </section>
    </Page>
  )
}
