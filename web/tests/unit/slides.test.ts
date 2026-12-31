import { describe, expect, it } from 'vitest'
import { joinPdf, MAX_BYTES, PART_SIZE, splitPdf } from '../../src/slides/parts'

const pdf = (size: number) => {
  const bytes = Uint8Array.from({ length: size }, (_, i) => i % 251)
  bytes.set(new TextEncoder().encode('%PDF-'))
  return bytes
}

describe('slideshow pieces', () => {
  it('puts a PDF back together exactly', () => {
    for (const size of [10, PART_SIZE, PART_SIZE + 1, 2_500_000]) {
      const parts = splitPdf(pdf(size))
      expect(parts.every((p) => p.length <= PART_SIZE)).toBe(true)
      expect(Buffer.compare(joinPdf(parts), pdf(size))).toBe(0)
    }
  })
  it('refuses other files and very large ones', () => {
    expect(() => splitPdf(new TextEncoder().encode('hello there'))).toThrow('Choose a PDF')
    expect(() => splitPdf(pdf(MAX_BYTES + 1))).toThrow('too large')
  })
})
