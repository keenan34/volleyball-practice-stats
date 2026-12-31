import type { GradeCounts } from '../scoring/scoring'

/** Normalized court shot. x: 0 (left sideline) to 100 (right sideline). y: 0 (top/server baseline) to 100 (bottom/receiver baseline), net at 50. Out-of-bounds landings fall outside [0, 100]. */
export type ShotOutcome = 'kill' | 'good' | 'inplay' | 'error'
export type ShotSkill = 'attack' | 'serve'
export type ShotPhase = 'all' | 'fbso' | 'transition'

export interface CourtShot {
  skill: ShotSkill
  /** Display name of the hitter or server, or 'Team' for team/rotation aggregate plots. */
  player: string
  /** Set call (e.g. 'Go', 'Hut', 'X', 'Dump') for attacks, or serve type ('Jump Float', 'Jump Spin', 'Standing Float') for serves. */
  category: string
  phase: ShotPhase
  /** Rotation 1–6 when extracted from rotational attack charts, otherwise null. */
  rotation: number | null
  x1: number
  y1: number
  x2: number
  y2: number
  outcome: ShotOutcome
  /** The block touched it, so the report only guesses where it would have landed. */
  guess?: true
}

export type PlayerRole = 'OUTSIDES' | 'OPPOSITES' | 'MIDDLES' | 'LIBEROS' | 'SETTERS' | 'OTHER'

export interface ScoutedPlayer {
  id: string
  jersey: string
  name: string
  role: PlayerRole
  points: number
  setsPlayed: number
  attack: {
    attempts: number
    kills: number
    killPct: number | null
    eff: number | null
    fbEff: number | null
    transEff: number | null
    errors: number
    errorPct: number | null
    blocked: number
    blockedPct: number | null
  }
  serve: {
    attempts: number
    eff: number | null
    aces: number
    errors: number
    errorPct: number | null
    pointScoringPct: number | null
    oppGoodPassPct: number | null
  }
  reception: {
    attempts: number
    index: number | null // 4-point VolleyMetrics passing index
    goodPasses: number
    goodPassPct: number | null
    errorAndOverpassPct: number | null
    jumpGoodPassPct: number | null
    jumpFloatGoodPassPct: number | null
    fbsoPct: number | null
  }
  defense: {
    blocks: number
    digs: number
  }
}

export interface RotationRow {
  rotation: 1 | 2 | 3 | 4 | 5 | 6
  fbsoPct: number | null
  soPct: number | null
  modSoPct: number | null
  earnedSoPct: number | null
  fbpsPct: number | null
  psPct: number | null
  pointDiff: number
  /** From Team Rotational Analysis FBSO/Transition pages. */
  fbsoAttempts: number | null
  fbsoEff: number | null
  transAttempts: number | null
  transEff: number | null
  /** Setter dump share (%) and efficiency in front-row rotations (R4–R6). */
  dumpPct: number | null
  dumpEff: number | null
}

export interface MatchSummary {
  opponent: string
  date: string
  result: string
  sets: string
}

export interface ConferenceRow {
  team: string
  killPct: number | null
  eff: number | null
  fbEff: number | null
  transEff: number | null
  errorPct: number | null
  blockedPct: number | null
  passIndex: number | null
  goodPassPct: number | null
  errorAndOverpassPct: number | null
  jumpGpPct: number | null
  jumpFloatGpPct: number | null
  oppGoodPassPct: number | null
  fbsoPct: number | null
}

export interface TeamTotals {
  setsPlayed: number
  attackAttempts: number
  kills: number
  killPct: number | null
  attackEff: number | null
  fbEff: number | null
  transEff: number | null
  attackErrorPct: number | null
  blockedPct: number | null
  serveAttempts: number
  aces: number
  serveErrorPct: number | null
  pointScoringPct: number | null
  oppGoodPassPct: number | null
  receptionAttempts: number
  passIndex: number | null
  goodPassPct: number | null
  errorAndOverpassPct: number | null
  jumpGoodPassPct: number | null
  jumpFloatGoodPassPct: number | null
  fbsoPct: number | null
  soPct: number | null
  pointDiff: number
}

export interface SetTypeSummary {
  name: string
  attempts: number
  eff: number | null
}

export interface ServeBreakdown {
  player: string
  serveType: string
  speed: string
  attempts: number
  acePct: number | null
  errorPct: number | null
  overpassPct: number | null
  psPct: number | null
}

/** One line of a college's own roster page. Anything the page leaves out is empty. */
export interface OpponentPlayer {
  jersey: string
  name: string
  position: string
  height: string
  year: string
}

export interface OpponentRoster {
  /** Such as 2027, or empty if the page did not say. */
  season: string
  savedAt: string
  players: OpponentPlayer[]
}

/** Staff-charted opponent receive grades on LFC's 0–3 scale. */
export interface StaffReceiveEntry {
  /** Matches ScoutedPlayer.id when tied to a VM player, or a generated key for new/manual players. */
  id: string
  jersey: string
  name: string
  /** Combined 0–3 counts when entered without splitting Float vs. Topspin. */
  all?: GradeCounts
  float?: GradeCounts
  topspin?: GradeCounts
  updatedAt: string
}

export interface ScoutingReport {
  id: string
  teamName: string
  teamCode: string
  matchCount: number
  fileName: string
  importedAt: string
  updatedAt: string
  matches: MatchSummary[]
  totals: TeamTotals
  players: ScoutedPlayer[]
  rotations: RotationRow[]
  setTypes: SetTypeSummary[]
  serveBreakdowns: ServeBreakdown[]
  conference: ConferenceRow[]
  shots: CourtShot[]
  /** Editable coach game-plan bullets for this opponent. */
  notes: string[]
  /** Pasted from the college's website, to see who left since the report. */
  roster?: OpponentRoster
  /** Staff-charted receive stats on LFC's 0–3 scale. */
  staffReceive?: StaffReceiveEntry[]
}
