import { z } from 'zod'
import type { Database } from '../db/database.js'
import { ObservationsRepo } from '../db/observations.js'
import { KnowledgeRepo } from '../db/knowledge.js'
import type { LLMProvider } from '../llm/provider.js'
import { calculateDecayedScore, shouldDeprecate } from '../scoring/scorer.js'

export const rescoreSchema = z.object({
  project: z.string().optional(),
})

interface RescoreResult {
  observations_updated: number
  observations_deprecated: number
  knowledge_updated: number
  knowledge_deprecated: number
}

/**
 * Calculate days since a given timestamp.
 */
function daysSince(timestamp: string | null, createdAt: string): number {
  const reference = timestamp || createdAt
  const ms = Date.now() - new Date(reference).getTime()
  return Math.floor(ms / (24 * 60 * 60 * 1000))
}

/**
 * Re-score observations for a project.
 */
function rescoreObservations(
  obs: ObservationsRepo,
  items: ReturnType<ObservationsRepo['listByProject']>
): { updated: number; deprecated: number } {
  const HALF_LIFE_DAYS = 14
  const DEPRECATE_THRESHOLD = 3
  const DEPRECATE_MAX_DAYS = 90

  let updated = 0
  let deprecated = 0

  for (const item of items) {
    const days = daysSince(item.last_accessed_at, item.created_at)
    const newScore = calculateDecayedScore(item.utility_score, item.access_count, days, HALF_LIFE_DAYS)
    obs.updateScore(item.id, newScore)
    updated++

    if (shouldDeprecate(newScore, days, DEPRECATE_THRESHOLD, DEPRECATE_MAX_DAYS)) {
      obs.updateStatus(item.id, 'deprecated')
      deprecated++
    }
  }

  return { updated, deprecated }
}

/**
 * Re-score knowledge for a project.
 */
function rescoreKnowledge(
  repo: KnowledgeRepo,
  items: ReturnType<KnowledgeRepo['listByProject']>
): { updated: number; deprecated: number } {
  const HALF_LIFE_DAYS = 14
  const DEPRECATE_THRESHOLD = 3
  const DEPRECATE_MAX_DAYS = 90

  let updated = 0
  let deprecated = 0

  for (const item of items) {
    const days = daysSince(item.last_accessed_at, item.created_at)
    const newScore = calculateDecayedScore(item.utility_score, item.access_count, days, HALF_LIFE_DAYS)
    repo.updateScore(item.id, newScore)
    updated++

    if (shouldDeprecate(newScore, days, DEPRECATE_THRESHOLD, DEPRECATE_MAX_DAYS)) {
      repo.updateStatus(item.id, 'deprecated')
      deprecated++
    }
  }

  return { updated, deprecated }
}

export async function rescore(
  db: Database,
  llm: LLMProvider,
  input: z.infer<typeof rescoreSchema>
) {
  const obs = new ObservationsRepo(db)
  const knowledge = new KnowledgeRepo(db)

  const result: RescoreResult = {
    observations_updated: 0,
    observations_deprecated: 0,
    knowledge_updated: 0,
    knowledge_deprecated: 0,
  }

  try {
    if (input.project) {
      // Single project
      const observations = obs.listByProject(input.project, 1000)
      const obsResult = rescoreObservations(obs, observations)
      result.observations_updated = obsResult.updated
      result.observations_deprecated = obsResult.deprecated

      const knowledgeItems = knowledge.listByProject(input.project, { status: 'active', limit: 1000 })
      const knowledgeResult = rescoreKnowledge(knowledge, knowledgeItems)
      result.knowledge_updated = knowledgeResult.updated
      result.knowledge_deprecated = knowledgeResult.deprecated
    } else {
      // All projects
      const projects = obs.listProjects()
      for (const projectInfo of projects) {
        const observations = obs.listByProject(projectInfo.project, 1000)
        const obsResult = rescoreObservations(obs, observations)
        result.observations_updated += obsResult.updated
        result.observations_deprecated += obsResult.deprecated

        const knowledgeItems = knowledge.listByProject(projectInfo.project, { status: 'active', limit: 1000 })
        const knowledgeResult = rescoreKnowledge(knowledge, knowledgeItems)
        result.knowledge_updated += knowledgeResult.updated
        result.knowledge_deprecated += knowledgeResult.deprecated
      }
    }

    return {
      content: [{
        type: 'text' as const,
        text: JSON.stringify(result),
      }],
    }
  } catch (e) {
    return {
      content: [{
        type: 'text' as const,
        text: `Rescore failed: ${(e as Error).message}`,
      }],
    }
  }
}
