import { useState } from 'react'
import { buildBoard, isPassing, PRACTICE_MIN_REPS, type Entry } from '../reports/board'
import { Court, Ladder, Segments, SkillSwitch } from '../reports/Court'
import { buildSessions, scoreSessions } from '../reports/passing'
import { useReport } from '../reports/useReport'
import { SERVE_LABEL, SERVE_TYPES, type ServeType } from '../scoring/scoring'
import type { PracticeBundle, PracticeRepository } from '../storage/types'

/** Who passed well in one practice, and who was better or worse than they usually are. */
export function PracticeBoard({ repository, bundle }: { repository: PracticeRepository; bundle: PracticeBundle }) {
  const { report } = useReport(repository, '')
  const [picked, setPicked] = useState<ServeType | null>(null)
  const [court, setCourt] = useState(false)
  if (!report) return null
  // An unfinished practice is scored here too, but only on its own page.
  const today = buildSessions([{ ...bundle, practice: { ...bundle.practice, status: 'finished' } }], null, report.players)
  const others = report.sessions.filter((s) => s.id !== bundle.practice.id)
  const reps = (serveType: ServeType) => scoreSessions(today, { serveType }).reps
  const recorded = SERVE_TYPES.filter((s) => reps(s) > 0)
  const serve = picked && recorded.includes(picked) ? picked : [...recorded].sort((a, b) => reps(b) - reps(a))[0]
  if (!serve) return null
  const board = buildBoard(serve, { ...report, chosen: today, settings: { ...report.settings, minReps: PRACTICE_MIN_REPS } })
  const change = (e: Entry) => {
    const usual = scoreSessions(others, { playerId: e.playerId, serveType: serve })
    return e.rank === null || usual.meanGrade === null || usual.reps < report.settings.minReps ? null : e.value - usual.meanGrade
  }
  const [best, lowest] = [board.ranked[0], board.ranked.at(-1)]
  const jump = board.ranked.map((e) => ({ e, by: change(e) ?? 0 })).sort((a, b) => b.by - a.by)[0]
  return (
    <section className="panel card" aria-label="Who passed well">
      <div className="board-tools">
      <h2>Who passed well</h2>
      {recorded.length > 1 && <SkillSwitch skills={recorded} value={serve} onChange={(s) => isPassing(s) && setPicked(s)} />}
      {best && <Segments label="View" value={court ? 'court' : 'list'} onChange={(v) => setCourt(v === 'court')} options={[{ value: 'list', label: 'List' }, { value: 'court', label: 'Court' }]} />}
      </div>
      <p>
        {best && lowest
          ? <>Best on {SERVE_LABEL[serve].toLowerCase()}: <strong>{best.label}</strong>, {best.text}.{best !== lowest && <> Lowest: <strong>{lowest.label}</strong>, {lowest.text}.</>}</>
          : `Nobody has ${PRACTICE_MIN_REPS} ${SERVE_LABEL[serve].toLowerCase()} reps in this practice yet.`}
      </p>
      {jump && jump.by >= 0.005 && <p>Most improved: <strong>{jump.e.label}</strong>, {jump.by.toFixed(2)} better than usual.</p>}
      {best && court ? <Court board={board} /> : <Ladder board={board} change={change} />}
    </section>
  )
}
