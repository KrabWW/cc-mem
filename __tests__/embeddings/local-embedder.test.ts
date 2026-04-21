import { describe, it, expect } from 'vitest'
import { localEmbed, cosineSimilarity } from '../../src/embeddings/local-embedder.js'

describe('localEmbed', () => {
  it('returns vector of correct size', () => {
    const vec = localEmbed('hello world')
    expect(vec.length).toBe(256)
  })

  it('is deterministic', () => {
    const a = localEmbed('test input')
    const b = localEmbed('test input')
    expect(a).toEqual(b)
  })

  it('different inputs produce different vectors', () => {
    const a = localEmbed('authentication module')
    const b = localEmbed('payment service')
    expect(a).not.toEqual(b)
  })

  it('vector is L2 normalized', () => {
    const vec = localEmbed('some text here')
    const mag = Math.sqrt(vec.reduce((sum, v) => sum + v * v, 0))
    expect(mag).toBeCloseTo(1, 5)
  })

  it('empty string still returns valid vector', () => {
    const vec = localEmbed('')
    expect(vec.length).toBe(256)
    expect(vec.every(v => v === 0)).toBe(true)
  })
})

describe('cosineSimilarity', () => {
  it('returns 1 for identical vectors', () => {
    const v = [1, 2, 3]
    expect(cosineSimilarity(v, v)).toBeCloseTo(1, 5)
  })

  it('returns 0 for orthogonal vectors', () => {
    expect(cosineSimilarity([1, 0], [0, 1])).toBeCloseTo(0, 5)
  })

  it('returns -1 for opposite vectors', () => {
    expect(cosineSimilarity([1, 0], [-1, 0])).toBeCloseTo(-1, 5)
  })

  it('throws for different length vectors', () => {
    expect(() => cosineSimilarity([1, 2], [1, 2, 3])).toThrow()
  })

  it('returns 0 for zero vectors', () => {
    expect(cosineSimilarity([0, 0, 0], [1, 2, 3])).toBeCloseTo(0, 5)
  })
})
