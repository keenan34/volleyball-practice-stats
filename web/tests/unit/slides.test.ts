import { describe, expect, it } from 'vitest'
import { joinSlides, MAX_BYTES, PART_SIZE, slidesKind, splitSlides } from '../../src/slides/parts'

const pdf = (size: number) => {
  const bytes = Uint8Array.from({ length: size }, (_, i) => i % 251)
  bytes.set(new TextEncoder().encode('%PDF-'))
  return bytes
}

describe('slideshow pieces', () => {
  it('puts a PDF back together exactly', () => {
    for (const size of [10, PART_SIZE, PART_SIZE + 1, 2_500_000]) {
      const parts = splitSlides(pdf(size))
      expect(parts.every((p) => p.length <= PART_SIZE)).toBe(true)
      expect(Buffer.compare(joinSlides(parts), pdf(size))).toBe(0)
    }
  })
  it('knows a web page from a PDF', () => {
    const of = (text: string) => slidesKind(new TextEncoder().encode(text))
    expect([of('%PDF-1.7'), of('\n<!DOCTYPE html>\n<html>'), of('<html lang="en">'), of('<svg>'), of('')]).toEqual(['pdf', 'page', 'page', null, null])
  })
  it('refuses other files and very large ones', () => {
    expect(() => splitSlides(new TextEncoder().encode('hello there'))).toThrow('Choose a PDF')
    expect(() => splitSlides(pdf(MAX_BYTES + 1))).toThrow('too large')
  })
})
