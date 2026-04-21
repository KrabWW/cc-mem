import { describe, it, expect } from 'vitest'
import { calculateDecayedScore, shouldDeprecate } from '../../src/scoring/scorer.js'

describe('calculateDecayedScore', () => {
  it('keeps score when just accessed', () => {
    expect(calculateDecayedScore(8, 0, 0)).toBe(8)
  })

  it('decays by half after one half-life (14 days)', () => {
    const result = calculateDecayedScore(10, 0, 14)
    expect(result).toBeCloseTo(5, 1)
  })

  it('boosts score with access count', () => {
    const noAccess = calculateDecayedScore(5, 0, 14)
    const withAccess = calculateDecayedScore(5, 10, 14)
    expect(withAccess).toBeGreaterThan(noAccess)
  })

  it('clamps score to 1-10 range', () => {
    expect(calculateDecayedScore(10, 1000, 0)).toBeLessThanOrEqual(10)
    expect(calculateDecayedScore(1, 0, 365)).toBeGreaterThanOrEqual(1)
  })

  it('does not go below 1', () => {
    const result = calculateDecayedScore(2, 0, 1000)
    expect(result).toBeGreaterThanOrEqual(1)
  })

  it('does not exceed 10 even with many accesses', () => {
    const result = calculateDecayedScore(10, 100, 0)
    expect(result).toBeLessThanOrEqual(10)
  })
})

describe('shouldDeprecate', () => {
  it('deprecates low score + old item (default: <=3 and >=90 days)', () => {
    expect(shouldDeprecate(2, 95)).toBe(true)
  })

  it('does not deprecate low score + recent item', () => {
    expect(shouldDeprecate(2, 5)).toBe(false)
  })

  it('does not deprecate low score + not old enough', () => {
    expect(shouldDeprecate(2, 35)).toBe(false)
  })

  it('does not deprecate high score + old item', () => {
    expect(shouldDeprecate(8, 100)).toBe(false)
  })

  it('respects custom thresholds', () => {
    expect(shouldDeprecate(3, 20, 4, 15)).toBe(true)
    expect(shouldDeprecate(3, 20, 2, 15)).toBe(false)
  })
})
