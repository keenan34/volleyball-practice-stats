import { useEffect, useMemo, useRef, useState } from 'react'
import { computeZoneSummary } from './insights'
import type { CourtShot } from './types'

export type MapMode = 'heat' | 'shots' | 'zones'

// Court viewBox includes a small out-of-bounds margin so long/wide errors appear clearly outside the lines.
const X_MIN = -14
const X_MAX = 114
const Y_MIN = -8
const Y_MAX = 112
const VB_W = X_MAX - X_MIN
const VB_H = Y_MAX - Y_MIN
const SMALL_SAMPLE = 25

/** Color ramp from transparent -> warm amber -> Lake Forest red -> deep crimson. */
function heatColor(t: number): [number, number, number, number] {
  if (t <= 0.06) return [0, 0, 0, 0]
  const u = Math.min(1, (t - 0.06) / 0.94)
  if (u < 0.35) {
    const k = u / 0.35
    return [255, Math.round(215 - 65 * k), Math.round(105 - 80 * k), Math.round(35 + 115 * k)]
  }
  if (u < 0.72) {
    const k = (u - 0.35) / 0.37
    return [Math.round(255 - 28 * k), Math.round(150 - 125 * k), Math.round(25 + 30 * k), Math.round(150 + 65 * k)]
  }
  const k = (u - 0.72) / 0.28
  return [Math.round(227 - 65 * k), Math.round(25 - 15 * k), Math.round(55 - 25 * k), Math.round(215 + 30 * k)]
}

/** Smooth 2D Gaussian kernel density heat map drawn on an offscreen grid and scaled onto a canvas. */
function drawHeatCanvas(canvas: HTMLCanvasElement, shots: readonly CourtShot[]): void {
  const gw = 128
  const gh = 120
  if (canvas.width !== gw) canvas.width = gw
  if (canvas.height !== gh) canvas.height = gh
  const ctx = canvas.getContext('2d')
  if (!ctx) return
  ctx.clearRect(0, 0, gw, gh)
  if (shots.length === 0) return

  const grid = new Float32Array(gw * gh)
  // Bandwidth in normalized court units (~7.5% of court width ~ 0.68 m)
  const sigma = 7.2
  const twoSig2 = 2 * sigma * sigma
  const radiusX = Math.ceil((sigma * 3 / VB_W) * gw)
  const radiusY = Math.ceil((sigma * 3 / VB_H) * gh)

  for (const s of shots) {
    const cx = ((s.x2 - X_MIN) / VB_W) * gw
    const cy = ((s.y2 - Y_MIN) / VB_H) * gh
    const x0 = Math.max(0, Math.floor(cx) - radiusX)
    const x1 = Math.min(gw - 1, Math.ceil(cx) + radiusX)
    const y0 = Math.max(0, Math.floor(cy) - radiusY)
    const y1 = Math.min(gh - 1, Math.ceil(cy) + radiusY)
    for (let gy = y0; gy <= y1; gy++) {
      const py = Y_MIN + ((gy + 0.5) / gh) * VB_H
      const dy = py - s.y2
      for (let gx = x0; gx <= x1; gx++) {
        const px = X_MIN + ((gx + 0.5) / gw) * VB_W
        const dx = px - s.x2
        grid[gy * gw + gx]! += Math.exp(-(dx * dx + dy * dy) / twoSig2)
      }
    }
  }

  let maxVal = 0
  for (let i = 0; i < grid.length; i++) {
    if (grid[i]! > maxVal) maxVal = grid[i]!
  }
  if (maxVal <= 0) return

  const img = ctx.createImageData(gw, gh)
  const data = img.data
  for (let i = 0; i < grid.length; i++) {
    const [r, g, b, a] = heatColor(grid[i]! / maxVal)
    const p = i * 4
    data[p] = r
    data[p + 1] = g
    data[p + 2] = b
    data[p + 3] = a
  }
  ctx.putImageData(img, 0, 0)
}

const OUTCOME_COLOR = {
  kill: '#066748',
  good: '#2f855a',
  inplay: '#c98a00',
  error: '#d62d43',
} as const

export function CourtHeatmap({
  shots: all,
  title,
  compact = false,
  defaultMode,
  skill = 'attack',
}: {
  shots: readonly CourtShot[]
  title: string
  compact?: boolean
  defaultMode?: MapMode
  skill?: 'attack' | 'serve'
}) {
  const shots = useMemo(() => all.filter((s) => !s.guess), [all]) // Only balls whose landing is known.
  const guesses = all.length - shots.length
  const autoMode: MapMode = defaultMode ?? (shots.length >= SMALL_SAMPLE ? 'heat' : 'shots')
  const [mode, setMode] = useState<MapMode>(autoMode)
  const [showLines, setShowLines] = useState(false)
  const canvasRef = useRef<HTMLCanvasElement>(null)

  const zones = useMemo(() => computeZoneSummary(shots), [shots])
  const maxZonePct = useMemo(() => Math.max(1, ...zones.zones.map((z) => z.pct)), [zones])
  const counts = useMemo(() => {
    let kills = 0
    let good = 0
    let inplay = 0
    let errors = 0
    for (const s of shots) {
      if (s.outcome === 'kill') kills++
      else if (s.outcome === 'good') good++
      else if (s.outcome === 'inplay') inplay++
      else errors++
    }
    return { kills, good, inplay, errors }
  }, [shots])

  useEffect(() => {
    if (mode !== 'heat' || !canvasRef.current) return
    drawHeatCanvas(canvasRef.current, shots)
  }, [mode, shots])

  const topZone = useMemo(
    () => [...zones.zones].sort((a, b) => b.count - a.count)[0],
    [zones],
  )

  return (
    <div className={`scout-court-card${compact ? ' compact' : ''}`}>
      <div className="scout-court-head">
        <div>
          <h3>{title}</h3>
          <p className="quiet">
            {shots.length} {shots.length === 1 ? 'ball' : 'balls'}
            {guesses > 0 && ` · ${guesses} block ${guesses === 1 ? 'touch' : 'touches'} left out, because the report only guesses where ${guesses === 1 ? 'it' : 'they'} would land`}
            {shots.length > 0 && shots.length < SMALL_SAMPLE && ' · Small sample'}
            {topZone && topZone.count > 0 && ` · Top zone: ${topZone.zone}, ${topZone.label.toLowerCase()} (${topZone.pct}%)`}
          </p>
        </div>
        {!compact && (
          <div className="scout-court-controls">
            <div className="segments" role="group" aria-label="Court display mode">
              {([
                ['heat', 'Heat map'],
                ['shots', 'Shot chart'],
                ['zones', 'Zone %'],
              ] as const).map(([v, label]) => (
                <button key={v} type="button" aria-pressed={mode === v} onClick={() => setMode(v)}>
                  {label}
                </button>
              ))}
            </div>
            {mode === 'heat' && (
              <label className="scout-check">
                <input type="checkbox" checked={showLines} onChange={(e) => setShowLines(e.target.checked)} />
                <span>Show paths</span>
              </label>
            )}
          </div>
        )}
      </div>

      <div className="scout-court-stage">
        {mode === 'heat' && <canvas ref={canvasRef} className="scout-heat-canvas" aria-hidden="true" />}
        <svg
          className="scout-court-svg"
          viewBox={`${X_MIN} ${Y_MIN} ${VB_W} ${VB_H}`}
          role="img"
          aria-label={`${title}: ${shots.length} balls mapped onto the volleyball court`}
        >
          {/* Outer court apron */}
          <rect x={X_MIN} y={Y_MIN} width={VB_W} height={VB_H} fill={mode === 'heat' ? 'transparent' : '#f8f8f9'} />
          {/* Official 9m x 18m playing court */}
          <rect
            x={0}
            y={0}
            width={100}
            height={100}
            fill={mode === 'heat' ? 'rgba(255,255,255,0.45)' : '#fff'}
            stroke="#17171a"
            strokeWidth={1.1}
          />
          {/* Zone % overlays on receiving half (y: 50..100) */}
          {mode === 'zones' &&
            zones.zones.map((z) => {
              const x = z.col * (100 / 3)
              const y = z.row === 0 ? 50 : 66.67
              const h = z.row === 0 ? 16.67 : 33.33
              const alpha = z.count > 0 ? 0.1 + (z.pct / maxZonePct) * 0.52 : 0.02
              const dark = alpha > 0.36
              return (
                <g key={z.zone}>
                  <rect
                    x={x}
                    y={y}
                    width={100 / 3}
                    height={h}
                    fill={`rgba(227, 25, 55, ${alpha.toFixed(2)})`}
                    stroke="#dfdfe3"
                    strokeWidth={0.6}
                  />
                  <text
                    x={x + 100 / 6}
                    y={y + h / 2 - 1.2}
                    textAnchor="middle"
                    fontSize={6.2}
                    fontWeight={750}
                    fill={dark ? '#fff' : '#17171a'}
                  >
                    {z.pct}%
                  </text>
                  <text
                    x={x + 100 / 6}
                    y={y + h / 2 + 4.4}
                    textAnchor="middle"
                    fontSize={3.1}
                    fontWeight={600}
                    fill={dark ? 'rgba(255,255,255,0.9)' : '#595b63'}
                  >
                    {skill === 'serve'
                      ? `Zone ${z.zone}: ${z.count} (${z.kills} A${z.good > 0 ? ` · ${z.good} T` : ''})`
                      : `Zone ${z.zone}: ${z.count} (${z.kills} K)`}
                  </text>
                </g>
              )
            })}

          {/* 3-meter attack lines */}
          <line x1={0} y1={33.33} x2={100} y2={33.33} stroke="#595b63" strokeWidth={0.75} strokeDasharray="2.5 2" />
          <line x1={0} y1={66.67} x2={100} y2={66.67} stroke="#595b63" strokeWidth={0.75} strokeDasharray="2.5 2" />
          {/* Net */}
          <line x1={-5} y1={50} x2={105} y2={50} stroke="#0b0b0c" strokeWidth={2.2} />
          {/* Side labels */}
          <text x={50} y={-2.2} textAnchor="middle" fontSize={3.2} fontWeight={650} fill="#595b63">
            OPPONENT ATTACK / SERVE SIDE
          </text>
          <text x={50} y={106.5} textAnchor="middle" fontSize={3.2} fontWeight={650} fill="#595b63">
            OUR SIDE, SEEN FROM OUR END LINE
          </text>

          {/* Subtle zone guide labels when not in Zone % mode */}
          {mode !== 'zones' && (
            <g fill="#8e9099" fontSize={3.2} fontWeight={600} textAnchor="middle" opacity={0.65}>
              <text x={16.7} y={60}>4</text>
              <text x={50} y={60}>3</text>
              <text x={83.3} y={60}>2</text>
              <text x={16.7} y={86}>5</text>
              <text x={50} y={86}>6</text>
              <text x={83.3} y={86}>1</text>
            </g>
          )}

          {/* Shot trajectories & outcome markers */}
          {(mode === 'shots' || (mode === 'heat' && showLines)) && (
            <g>
              {shots.map((s, idx) => {
                const col = OUTCOME_COLOR[s.outcome]
                const lineOpacity = mode === 'heat' ? 0.16 : shots.length > 200 ? 0.18 : 0.34
                return (
                  <g key={idx}>
                    <line
                      x1={s.x1}
                      y1={s.y1}
                      x2={s.x2}
                      y2={s.y2}
                      stroke={col}
                      strokeWidth={0.55}
                      strokeOpacity={lineOpacity}
                    />
                    {mode === 'shots' && s.outcome === 'error' && (
                      <path
                        d={`M${s.x2 - 1.3} ${s.y2 - 1.3}L${s.x2 + 1.3} ${s.y2 + 1.3}M${s.x2 + 1.3} ${s.y2 - 1.3}L${s.x2 - 1.3} ${s.y2 + 1.3}`}
                        stroke={col}
                        strokeWidth={0.85}
                      />
                    )}
                    {mode === 'shots' && s.outcome === 'inplay' && (
                      <rect
                        x={s.x2 - 1.15}
                        y={s.y2 - 1.15}
                        width={2.3}
                        height={2.3}
                        fill={col}
                        fillOpacity={0.85}
                      />
                    )}
                    {mode === 'shots' && (s.outcome === 'kill' || s.outcome === 'good') && (
                      <circle cx={s.x2} cy={s.y2} r={1.35} fill={col} fillOpacity={0.9} />
                    )}
                  </g>
                )
              })}
            </g>
          )}

          {shots.length === 0 && (
            <text x={50} y={76} textAnchor="middle" fontSize={4} fill="#595b63">
              No shots match these filters
            </text>
          )}
        </svg>
      </div>

      {/* Outcome legend & quick counts */}
      <div className="scout-court-foot">
        <span className="scout-stat-chip kill">
          <i aria-hidden="true" /> Kills / Aces: <b>{counts.kills}</b>
          {shots.length > 0 && ` (${Math.round((counts.kills / shots.length) * 100)}%)`}
        </span>
        <span className="scout-stat-chip good">
          <i aria-hidden="true" /> Tough / Pos: <b>{counts.good}</b>
        </span>
        <span className="scout-stat-chip inplay">
          <i aria-hidden="true" /> In-Play: <b>{counts.inplay}</b>
        </span>
        <span className="scout-stat-chip error">
          <i aria-hidden="true" /> Errors: <b>{counts.errors}</b>
          {shots.length > 0 && ` (${Math.round((counts.errors / shots.length) * 100)}%)`}
        </span>
        {zones.outOfBounds > 0 && (
          <span className="quiet">Out of bounds: <b>{zones.outOfBounds}</b></span>
        )}
      </div>
    </div>
  )
}
