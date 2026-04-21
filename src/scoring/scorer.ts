/**
 * Calculate decayed utility score based on Nemori-style scoring.
 *
 * Formula: clamp(1, 10, currentScore * 0.5^(daysSinceAccess/14) + min(accessCount * 0.3, 3))
 *
 * - Half-life of 14 days means score halves every 2 weeks without access
 * - Each access boosts score, capped at +3 from access count
 * - Final score is clamped between 1 and 10
 *
 * @param currentScore - The current utility score (1-10)
 * @param accessCount - Number of times this item has been accessed
 * @param daysSinceAccess - Days since last access (or since creation if never accessed)
 * @param halfLifeDays - Half-life in days (default: 14)
 * @returns The new decayed score (1-10)
 */
export function calculateDecayedScore(
  currentScore: number,
  accessCount: number,
  daysSinceAccess: number,
  halfLifeDays: number = 14
): number {
  const decayFactor = Math.pow(0.5, daysSinceAccess / halfLifeDays)
  const decayedScore = currentScore * decayFactor
  const accessBonus = Math.min(accessCount * 0.3, 3)
  const newScore = decayedScore + accessBonus
  return Math.max(1, Math.min(10, newScore))
}

/**
 * Determine if an item should be auto-deprecated based on score and access.
 *
 * @param score - Current utility score
 * @param daysSinceAccess - Days since last access
 * @param threshold - Score threshold below which items are candidates for deprecation (default: 3)
 * @param maxDays - Maximum days without access before deprecation consideration (default: 90)
 * @returns true if item should be deprecated
 */
export function shouldDeprecate(
  score: number,
  daysSinceAccess: number,
  threshold: number = 3,
  maxDays: number = 90
): boolean {
  return score <= threshold && daysSinceAccess >= maxDays
}
