/** iPad: opens the share sheet (Save to Files). Elsewhere: a normal download. */
export async function saveFile(
  name: string,
  text: string,
  type = 'text/csv;charset=utf-8',
): Promise<'shared' | 'downloaded' | 'cancelled'> {
  const file = new File([text], name, { type })
  const touch = matchMedia('(pointer: coarse)').matches
  if (touch && navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file] })
      return 'shared'
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') return 'cancelled'
      // Sharing was refused, so fall back to a download.
    }
  }
  const url = URL.createObjectURL(file)
  const link = document.createElement('a')
  link.href = url
  link.download = name
  document.body.append(link)
  link.click()
  link.remove()
  setTimeout(() => URL.revokeObjectURL(url), 60_000)
  return 'downloaded'
}
