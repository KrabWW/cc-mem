import type { Database } from '../db/database.js'
import { ObservationsRepo } from '../db/observations.js'
import { KnowledgeRepo } from '../db/knowledge.js'
import { calculateDecayedScore, shouldDeprecate, calculateStrategicDecay, shouldDeprecateStrategic } from './scorer.js'
import type { ForgettingStrategy } from './scorer.js'

const RESCORE_INTERVAL_HOURS = Number.parseInt(process.env.CC_MEM_RESCORE_INTERVAL_HOURS || '24', 10)
const DEPRECATE_THRESHOLD = 3
const DEPRECATE_MAX_DAYS = 90
const HALF_LIFE_DAYS = 14
const FORGETTING_STRATEGY = (process.env.CC_MEM_FORGETTING_STRATEGY || 'hybrid') as ForgettingStrategy

interface DecayState {
  intervalId: NodeJS.Timeout | null
  isRunning: boolean
}

const state: DecayState = {
  intervalId: null,
  isRunning: false,
}

/**
 * Calculate days since a given timestamp.
 * Returns days since access, or days since creation if never accessed.
 */
function daysSince(timestamp: string | null, createdAt: string): number {
  const reference = timestamp || createdAt
  const ms = Date.now() - new Date(reference).getTime()
  return Math.floor(ms / (24 * 60 * 60 * 1000))
}

/**
 * Re-score and potentially deprecate items for a single project.
 */
async function processProject(db: Database, project: string): Promise<{ updated: number; deprecated: number }> {
  const obs = new ObservationsRepo(db)
  const knowledge = new KnowledgeRepo(db)

  let updated = 0
  let deprecated = 0

  // Process observations
  const observations = obs.listByProject(project, 1000)
  for (const item of observations) {
    const days = daysSince(item.last_accessed_at, item.created_at)
    const itemType = (item as unknown as Record<string, unknown>).type as string | undefined
    const newScore = itemType
      ? calculateStrategicDecay(item.utility_score, item.access_count, days, itemType, FORGETTING_STRATEGY)
      : calculateDecayedScore(item.utility_score, item.access_count, days, HALF_LIFE_DAYS)
    obs.updateScore(item.id, newScore)
    updated++

    const shouldDrop = itemType
      ? shouldDeprecateStrategic(newScore, days, itemType, FORGETTING_STRATEGY)
      : shouldDeprecate(newScore, days, DEPRECATE_THRESHOLD, DEPRECATE_MAX_DAYS)
    if (shouldDrop) {
      obs.updateStatus(item.id, 'deprecated')
      deprecated++
    }
  }

  // Process knowledge
  const knowledgeItems = knowledge.listByProject(project, { status: 'active', limit: 1000 })
  for (const item of knowledgeItems) {
    const days = daysSince(item.last_accessed_at, item.created_at)
    const itemType = (item as unknown as Record<string, unknown>).type as string | undefined
    const newScore = itemType
      ? calculateStrategicDecay(item.utility_score, item.access_count, days, itemType, FORGETTING_STRATEGY)
      : calculateDecayedScore(item.utility_score, item.access_count, days, HALF_LIFE_DAYS)
    knowledge.updateScore(item.id, newScore)
    updated++

    const shouldDrop = itemType
      ? shouldDeprecateStrategic(newScore, days, itemType, FORGETTING_STRATEGY)
      : shouldDeprecate(newScore, days, DEPRECATE_THRESHOLD, DEPRECATE_MAX_DAYS)
    if (shouldDrop) {
      knowledge.updateStatus(item.id, 'deprecated')
      deprecated++
    }
  }

  return { updated, deprecated }
}

/**
 * Run a single decay pass across all projects.
 */
export async function runDecayPass(db: Database): Promise<{ updated: number; deprecated: number; projects: number }> {
  const obs = new ObservationsRepo(db)
  const projects = obs.listProjects()

  let totalUpdated = 0
  let totalDeprecated = 0

  for (const projectInfo of projects) {
    const result = await processProject(db, projectInfo.project)
    totalUpdated += result.updated
    totalDeprecated += result.deprecated
  }

  return { updated: totalUpdated, deprecated: totalDeprecated, projects: projects.length }
}

/**
 * Start the background decay timer.
 * Returns a cleanup function to stop the timer.
 */
export function startDecayTimer(db: Database): () => void {
  if (state.isRunning) {
    return () => {}
  }

  state.isRunning = true

  // Run immediately on start, then on interval
  const intervalMs = RESCORE_INTERVAL_HOURS * 60 * 60 * 1000

  state.intervalId = setInterval(async () => {
    try {
      await runDecayPass(db)
    } catch (e) {
      // Silently fail — don't crash the server
      console.error('Decay pass error:', (e as Error).message)
    }
  }, intervalMs)

  // Return cleanup function
  return () => {
    if (state.intervalId) {
      clearInterval(state.intervalId)
      state.intervalId = null
    }
    state.isRunning = false
  }
}
