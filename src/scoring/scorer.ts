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

/**
 * Signals for multi-signal composed quality scoring of knowledge entries.
 */
export interface KnowledgeQualitySignals {
  relevanceScore: number    // 0-1: retrieval and usage frequency
  durabilityScore: number   // 0-1: how long it stays useful
  compactnessScore: number  // 0-1: conciseness (shorter = better)
  uniquenessScore: number   // 0-1: dedup signal
}

/**
 * Compose quality signals into a single 0-1 score using weighted sum.
 *
 * Weights: relevance=0.4, durability=0.25, compactness=0.2, uniqueness=0.15
 */
export function calculateKnowledgeQuality(signals: KnowledgeQualitySignals): number {
  const weights = { relevance: 0.4, durability: 0.25, compactness: 0.2, uniqueness: 0.15 }
  const raw =
    signals.relevanceScore * weights.relevance +
    signals.durabilityScore * weights.durability +
    signals.compactnessScore * weights.compactness +
    signals.uniquenessScore * weights.uniqueness
  return Math.max(0, Math.min(1, raw))
}

/**
 * Normalize access frequency into a 0-1 relevance score.
 * Uses log scaling so growth flattens at high access counts.
 */
export function calculateRelevance(accessCount: number, daysSinceCreation: number): number {
  if (daysSinceCreation <= 0) daysSinceCreation = 1
  const frequency = accessCount / daysSinceCreation
  return Math.min(1, Math.log(1 + frequency * 10) / Math.log(11))
}

/**
 * Ratio of active lifetime relative to total age.
 * An item accessed recently relative to its age is more durable.
 */
export function calculateDurability(createdAt: string, lastAccessedAt: string | null): number {
  const created = new Date(createdAt).getTime()
  const now = Date.now()
  const totalAge = now - created
  if (totalAge <= 0) return 1

  if (!lastAccessedAt) {
    // Never accessed — durability based on age alone, decays over time
    return Math.max(0, 1 - totalAge / (180 * 86_400_000))
  }
  const lastAccess = new Date(lastAccessedAt).getTime()
  const activeSpan = lastAccess - created
  return Math.min(1, activeSpan / totalAge)
}

/**
 * Inverse of text length, normalized.
 * Shorter, concise knowledge entries score higher.
 */
export function calculateCompactness(summary: string, detail?: string | null): number {
  const totalLength = summary.length + (detail?.length ?? 0)
  // Sweet spot around 100-200 chars; very long entries penalized
  const ideal = 150
  return Math.max(0, 1 - Math.abs(totalLength - ideal) / (ideal * 3))
}

/**
 * Penalize duplicate knowledge. uniqueCount is the number of existing
 * entries with similar content. 0 similar = 1.0, scales down from there.
 */
export function calculateUniqueness(existingCount: number): number {
  return Math.max(0, 1 / (1 + existingCount))
}

// ---------------------------------------------------------------------------
// Strategic forgetting
// ---------------------------------------------------------------------------

/** Type-specific half-lives (in days) */
const TYPE_HALF_LIFE: Record<string, number> = {
  blocker: 56,      // Very slow decay (8 weeks)
  action: 28,       // Slow decay (4 weeks)
  conclusion: 21,   // Medium-slow (3 weeks)
  task_state: 14,   // Default (2 weeks)
  reference: 7,     // Fast decay (1 week)
  insight: 14,
  decision: 28,
  pattern: 21,
}

/** Forgetting strategies */
export type ForgettingStrategy = 'time-only' | 'importance-based' | 'type-aware' | 'hybrid'

/**
 * Calculate decayed score using a configurable forgetting strategy.
 *
 * - **time-only**: pure exponential decay (original behaviour)
 * - **importance-based**: high-importance items decay slower
 * - **type-aware**: each semantic type has its own half-life
 * - **hybrid** (default): combines type-aware half-life with an importance modifier
 */
export function calculateStrategicDecay(
  currentScore: number,
  accessCount: number,
  daysSinceAccess: number,
  type: string,
  strategy: ForgettingStrategy = 'hybrid'
): number {
  switch (strategy) {
    case 'time-only':
      return calculateDecayedScore(currentScore, accessCount, daysSinceAccess)
    case 'importance-based': {
      const importanceFactor = currentScore >= 7 ? 2.0 : currentScore >= 4 ? 1.0 : 0.5
      return calculateDecayedScore(currentScore, accessCount, daysSinceAccess, 14 * importanceFactor)
    }
    case 'type-aware': {
      const halfLife = TYPE_HALF_LIFE[type] ?? 14
      return calculateDecayedScore(currentScore, accessCount, daysSinceAccess, halfLife)
    }
    case 'hybrid': {
      const typeHalfLife = TYPE_HALF_LIFE[type] ?? 14
      const importanceMod = currentScore >= 7 ? 1.5 : currentScore >= 4 ? 1.0 : 0.75
      return calculateDecayedScore(currentScore, accessCount, daysSinceAccess, typeHalfLife * importanceMod)
    }
  }
}

/**
 * Determine if an item should be deprecated using type-aware thresholds.
 *
 * Blockers almost never auto-deprecate; references deprecate more easily.
 */
export function shouldDeprecateStrategic(
  score: number,
  daysSinceAccess: number,
  type: string,
  _strategy: ForgettingStrategy = 'hybrid'
): boolean {
  const typeThresholds: Record<string, number> = {
    blocker: 1,      // Almost never auto-deprecate
    action: 2,
    conclusion: 3,
    reference: 4,    // Easier to deprecate
  }
  const threshold = typeThresholds[type] ?? 3
  const maxDays = type === 'blocker' ? 365 : 90
  return score <= threshold && daysSinceAccess >= maxDays
}
