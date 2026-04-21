import type { Database } from '../db/database.js'
import type { Observation } from '../db/observations.js'
import { ObservationsRepo } from '../db/observations.js'

export interface ContextBuilderResult {
  observation: Observation
  contextText: string
}

/**
 * Phase 1: Build text context from observation
 */
export async function buildContext(
  db: Database,
  observationId: string
): Promise<ContextBuilderResult> {
  const obsRepo = new ObservationsRepo(db)
  const observation = obsRepo.getById(observationId)

  if (!observation) {
    throw new Error(`Observation ${observationId} not found`)
  }

  // Assemble text context from observation fields
  const contextParts: string[] = []
  contextParts.push(`Title: ${observation.title}`)

  if (observation.narrative) {
    contextParts.push(`Narrative: ${observation.narrative}`)
  }

  if (observation.facts) {
    contextParts.push(`Facts: ${observation.facts}`)
  }

  if (observation.concepts) {
    contextParts.push(`Concepts: ${observation.concepts}`)
  }

  const contextText = contextParts.join('\n')

  return { observation, contextText }
}
