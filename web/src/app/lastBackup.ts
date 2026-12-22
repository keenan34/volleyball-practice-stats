const KEY = 'last-backup-at'

/** Only a reminder, so a browser that blocks this storage loses nothing important. */
export function lastBackupAt(): string | null {
  try {
    return localStorage.getItem(KEY)
  } catch {
    return null
  }
}

export function markBackedUp(at = new Date()): void {
  try {
    localStorage.setItem(KEY, at.toISOString())
  } catch {
    // The reminder simply stays visible.
  }
}
