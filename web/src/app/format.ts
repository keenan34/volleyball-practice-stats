export const datePart = (localDate: string, options: Intl.DateTimeFormatOptions): string =>
  new Date(`${localDate}T12:00:00Z`).toLocaleDateString('en-US', { timeZone: 'UTC', ...options })

export const formatDate = (localDate: string): string =>
  datePart(localDate, { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' })
export const shortDate = (localDate: string): string => datePart(localDate, { month: 'short', day: 'numeric' })

export const count = (n: number, one: string, many = `${one}s`): string => `${n.toLocaleString('en-US')} ${n === 1 ? one : many}`
export const repCount = (n: number): string => count(n, 'rep')
