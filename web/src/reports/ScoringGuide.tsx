import { useCallback } from 'react'
import { useLoad } from '../app/hooks'
import { Sheet } from '../app/ui'
import { SERVE_LABEL, SERVE_TYPES } from '../scoring/scoring'
import { DEFAULT_SETTINGS, type PracticeRepository } from '../storage/types'

const OPEN = 'open-scoring-guide'
export const openGuide = () => dispatchEvent(new Event(OPEN))
export const onOpenGuide = (run: () => void) => { addEventListener(OPEN, run); return () => removeEventListener(OPEN, run) }

const GRADE_MEANING = [
  ['3', 'Perfect or positive. The middle can be set.'],
  ['2', 'The middle is out, but both pins can still be set.'],
  ['1', 'Poor.'],
  ['0', 'An overpass or an error. An ace nobody touches is a 0 for whoever was closest to the ball.'],
] as const

export function ScoringGuide({ repository, onClose }: { repository: PracticeRepository; onClose: () => void }) {
  const { data: team } = useLoad(useCallback(() => repository.initialize(), [repository]))
  const settings = team?.settings ?? DEFAULT_SETTINGS
  return (
    <Sheet title="Scoring guide" onClose={onClose}>
      <div className="guide stack">
        <h3>Passing grades</h3>
        <dl>{GRADE_MEANING.map(([g, text]) => <div key={g}><dt>{g}</dt><dd>{text}</dd></div>)}</dl>
        <p>A player’s number is the average of their grades. Float and topspin are always kept apart.</p>
        <h3>Colors</h3>
        <p className="badges"><span className="badge strong">Strong</span><span className="badge middle">In between</span><span className="badge low">Needs work</span><span className="badge limited">Few</span></p>
        {SERVE_TYPES.map((s) => {
          const t = settings.targets[s]
          return <p key={s}><b>{SERVE_LABEL[s]}:</b> {t ? `strong above ${t.strong}, needs work below ${t.low}. The middle includes both limits.` : 'no target set yet, so it compares with the team average.'}</p>
        })}
        <p><b>Attack, serve and short court</b> have no targets. They are green above the team’s combined result and red below it. Short court compares with an even record.</p>
        <h3>Ranks</h3>
        <p>The rank is a player’s place among teammates with at least {settings.minReps} reps in that skill. “Few” means less than that. Short court has no minimum. A dash means nothing was recorded. Ties share a rank, and searching never changes it.</p>
        <p><b>Needs work</b> puts the players with the most red results first and names those skills. If two players have the same number, the one further behind their teammates comes first.</p>
        <h3>How the others are counted</h3>
        <p>Attack efficiency is kills minus errors, divided by attempts. Serve efficiency is aces minus errors, divided by serves. Short court is wins and losses, ranked by the share won.</p>
        <p>These come from Excel. Totals imported without a date show for all practices only.</p>
        <h3>Skill profile</h3>
        <p>Each corner shows where a player falls among ranked teammates, from 0 in the middle to 100 at the edge. It counts everyone below them, plus half of anyone tied. The dashed line is the team average on the same scale.</p>
      </div>
    </Sheet>
  )
}
