import type { Grade, ServeType } from '../scoring/scoring'
import type { Drill, Operation, PracticeRepository, Reception } from '../storage/types'

export interface RecorderState {
  reps: readonly Reception[]
  serveType: ServeType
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

  undo(): Promise<void> {
    const target = latestActive(this.state.reps)
    if (!target) return Promise.resolve()
    const at = new Date().toISOString()
    return this.enqueue(
      {
        kind: 'void',
        operationId: crypto.randomUUID(),
        at,
        receptionId: target.id,
        expectedRevision: target.revision,
      },
      {
        reps: this.state.reps.map((r) =>
          r.id === target.id ? { ...r, revision: r.revision + 1, voidedAt: at } : r,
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
