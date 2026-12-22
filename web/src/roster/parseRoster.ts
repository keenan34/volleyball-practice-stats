export interface RosterLine {
  displayName: string
  jersey: string
}

/**
 * Reads "12 Player Name" lines, or a roster page copied from the athletics website, where
 * "Player Name - View Profile" is followed by a line holding only the number.
 */
export function parseRoster(text: string): RosterLine[] {
  const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean)
  const found: RosterLine[] = []
  const add = (displayName: string, jersey: string) => {
    const name = displayName.trim().slice(0, 40)
    if (!found.some((f) => f.displayName === name && f.jersey === jersey)) found.push({ displayName: name, jersey })
  }
  const profile = /^(.+?)\s*-\s*View Profile$/i
  if (lines.some((l) => profile.test(l))) {
    lines.forEach((line, i) => {
      const name = profile.exec(line)?.[1]
      const number = name && lines.slice(i + 1, i + 5).find((l) => /^\d{1,3}$/.test(l))
      if (name && number) add(name, number)
    })
    return found
  }
  for (const line of lines) {
    const m = /^#?(\d{1,3})[\s.,:-]+(\p{L}.*)$/u.exec(line)
    if (m) add(m[2]!, m[1]!)
  }
  return found
}
