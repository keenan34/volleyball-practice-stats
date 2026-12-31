/** One document holds under 1 MB, so a slideshow is stored in up to six pieces. */
export const PART_SIZE = 900_000
export const MAX_PARTS = 6
export const MAX_BYTES = PART_SIZE * MAX_PARTS

/** Told apart by how the file starts, whatever it is called. */
export function slidesKind(bytes: Uint8Array): 'pdf' | 'page' | null {
  const start = new TextDecoder().decode(bytes.subarray(0, 200)).trimStart()
  return start.startsWith('%PDF-') ? 'pdf' : /^<(!doctype html|html)[\s>]/i.test(start) ? 'page' : null
}

export function splitSlides(bytes: Uint8Array): Uint8Array[] {
  if (!slidesKind(bytes)) throw new Error('Choose a PDF or a web page (.html) file.')
  if (bytes.length > MAX_BYTES) throw new Error('That file is too large. The limit is 5 MB.')
  return Array.from({ length: Math.ceil(bytes.length / PART_SIZE) }, (_, i) => bytes.slice(i * PART_SIZE, (i + 1) * PART_SIZE))
}

export function joinSlides(parts: readonly Uint8Array[]): Uint8Array {
  const all = new Uint8Array(parts.reduce((n, p) => n + p.length, 0))
  let at = 0
  for (const p of parts) {
    all.set(p, at)
    at += p.length
  }
  return all
}
