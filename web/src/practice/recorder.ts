import type { Grade, ServeType } from '../scoring/scoring'
import type { Correction, Drill, LineupEntry, Operation, PracticeRepository, Reception } from '../storage/types'

export interface RecorderState {
  reps: readonly Reception[]
  serveType: ServeType
  lineup: readonly LineupEntry[]
  /** Changes not yet confirmed by device storage. */
  unsaved: number
  error: string | null
  lastEntry: Reception | null
}

const latestActive = (reps: readonly Reception[]): Reception | null =>
  reps.reduce<Reception | null>(
    (best, r) =>
      r.voidedAt === null && (best === null || r.sequence > best.sequence) ? r : best,
    null,
  )

/**
 * Shows a tap at once and writes operations one at a time, in order.
 * If a write fails, it and everything after it stay in memory until a retry works.
 */
export class DrillRecorder {
  private state: RecorderState
  private queue: Operation[] = []
  private flushing: Promise<void> | null = null
  private listeners = new Set<() => void>()
  private nextSequence: number

  constructor(
    private readonly repository: Pick<PracticeRepository, 'apply'>,
    private readonly drill: Drill,
    reps: readonly Reception[],
  ) {
    this.nextSequence = reps.reduce((max, r) => Math.max(max, r.sequence), 0) + 1
    this.state = {
      reps,
      serveType: drill.selectedServeType,
      lineup: drill.lineup,
      unsaved: 0,
      error: null,
      lastEntry: latestActive(reps),
    }
  }

  getState = (): RecorderState => this.state

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  record(playerId: string, grade: Grade): Promise<void> {
    const at = new Date().toISOString()
    const reception: Reception = {
      id: crypto.randomUUID(),
      drillId: this.drill.id,
      playerId,
      serveType: this.state.serveType,
      grade,
      sequence: this.nextSequence++,
      capturedAt: at,
      revision: 1,
      voidedAt: null,
    }
    return this.enqueue(
      { kind: 'create', operationId: crypto.randomUUID(), at, reception },
      { reps: [...this.state.reps, reception] },
    )
  }

  /** Removes the active rep with the highest sequence, whatever was edited last. */
  undo(): Promise<void> {
    const target = latestActive(this.state.reps)
    return target ? this.remove(target.id) : Promise.resolve()
  }

  remove(id: string): Promise<void> {
    return this.setVoided(id, 'void')
  }

  restore(id: string): Promise<void> {
    return this.setVoided(id, 'restore')
  }

  /** Changes only what differs. Does nothing if the rep already matches. */
  correct(ids: readonly string[], patch: Correction): Promise<void> {
    const wanted = new Set(ids)
    const targets = this.state.reps.filter(
      (r) =>
        wanted.has(r.id) &&
        r.voidedAt === null &&
        Object.entries(patch).some(([key, value]) => r[key as keyof Correction] !== value),
    )
    if (targets.length === 0) return Promise.resolve()
    const changed = new Set(targets.map((r) => r.id))
    return this.enqueue(
      {
        kind: 'correct',
        operationId: crypto.randomUUID(),
        at: new Date().toISOString(),
        targets: targets.map((r) => ({ receptionId: r.id, expectedRevision: r.revision })),
        patch,
      },
      {
        reps: this.state.reps.map((r) =>
          changed.has(r.id) ? { ...r, ...patch, revision: r.revision + 1 } : r,
        ),
      },
    )
  }

  /** Fixes a forgotten switch: relabels the last reps and keeps recording that serve type. */
  async changeServeOfLast(count: number, serveType: ServeType): Promise<void> {
    const ids = this.state.reps
      .filter((r) => r.voidedAt === null)
      .sort((a, b) => b.sequence - a.sequence)
      .slice(0, count)
      .map((r) => r.id)
    await Promise.all([this.correct(ids, { serveType }), this.setServeType(serveType)])
  }

  private setVoided(id: string, kind: 'void' | 'restore'): Promise<void> {
    const target = this.state.reps.find((r) => r.id === id)
    if (!target || (target.voidedAt === null) !== (kind === 'void')) return Promise.resolve()
    const at = new Date().toISOString()
    return this.enqueue(
      { kind, operationId: crypto.randomUUID(), at, receptionId: id, expectedRevision: target.revision },
      {
        reps: this.state.reps.map((r) =>
          r.id === id
            ? { ...r, revision: r.revision + 1, voidedAt: kind === 'void' ? at : null }
            : r,
        ),
      },
    )
  }

  setServeType(serveType: ServeType): Promise<void> {
    if (serveType === this.state.serveType) return Promise.resolve()
    return this.enqueue(
      {
        kind: 'set-serve',
        operationId: crypto.randomUUID(),
        at: new Date().toISOString(),
        drillId: this.drill.id,
        serveType,
      },
      { serveType },
    )
  }

  /** Adds a passer, or takes one out or back in. Someone taken out keeps their reps. */
  togglePasser(player: { id: string; name: string; jersey: string }): Promise<void> {
    const now = this.state.lineup
    const lineup = now.some((e) => e.playerId === player.id)
      ? now.map((e) => (e.playerId === player.id ? { ...e, active: !e.active } : e))
      : [...now, { playerId: player.id, label: player.name, jersey: player.jersey, active: true }]
    if (!lineup.some((e) => e.active)) return Promise.resolve()
    return this.enqueue(
      { kind: 'set-lineup', operationId: crypto.randomUUID(), at: new Date().toISOString(), drillId: this.drill.id, lineup },
      { lineup },
    )
  }

  /** Resolves when the queue is empty or a write has failed. Never rejects. */
  retry(): Promise<void> {
    this.flushing ??= this.flush().finally(() => {
      this.flushing = null
    })
    return this.flushing
  }

  private enqueue(op: Operation, patch: Partial<RecorderState>): Promise<void> {
    this.queue.push(op)
    this.update({ ...patch, unsaved: this.queue.length })
    return this.retry()
  }

  private async flush(): Promise<void> {
    while (this.queue[0]) {
      try {
        await this.repository.apply(this.queue[0])
      } catch (error) {
        this.update({ error: error instanceof Error ? error.message : String(error) })
        return
      }
      this.queue.shift()
      this.update({ unsaved: this.queue.length, error: null })
    }
  }

  private update(patch: Partial<RecorderState>): void {
    const next = { ...this.state, ...patch }
    next.lastEntry = latestActive(next.reps)
    this.state = next
    this.listeners.forEach((l) => l())
  }
}
