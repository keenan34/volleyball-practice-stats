/** One document holds under 1 MB, so a PDF is stored in up to six pieces. */
export const PART_SIZE = 900_000
export const MAX_PARTS = 6
export const MAX_BYTES = PART_SIZE * MAX_PARTS

export function splitPdf(bytes: Uint8Array): Uint8Array[] {
  if (new TextDecoder('latin1').decode(bytes.subarray(0, 5)) !== '%PDF-') throw new Error('Choose a PDF file.')
  if (bytes.length > MAX_BYTES) throw new Error('That PDF is too large. The limit is 5 MB.')
  return Array.from({ length: Math.ceil(bytes.length / PART_SIZE) }, (_, i) => bytes.slice(i * PART_SIZE, (i + 1) * PART_SIZE))
}

export function joinPdf(parts: readonly Uint8Array[]): Uint8Array {
  const all = new Uint8Array(parts.reduce((n, p) => n + p.length, 0))
  let at = 0
  for (const p of parts) {
    all.set(p, at)
    at += p.length
  }
  return all
}
