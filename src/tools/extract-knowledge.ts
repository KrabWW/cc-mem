import { z } from 'zod'
import type { Database } from '../db/database.js'
import { ObservationsRepo } from '../db/observations.js'
import { KnowledgeRepo } from '../db/knowledge.js'
import type { LLMProvider } from '../llm/provider.js'
import { v7 as uuidv7 } from 'uuid'
import { verifyKnowledgeEntry } from '../verification/verifier.js'
import { runPipeline } from '../pipeline/runner.js'
import { EmbeddingEngine } from '../embeddings/engine.js'
import { EmbeddingStore } from '../embeddings/store.js'

export const extractKnowledgeSchema = z.object({
  observation_id: z.string(),
})

export async function extractKnowledge(
  db: Database,
  llm: LLMProvider,
  input: z.infer<typeof extractKnowledgeSchema>
) {
  const obs = new ObservationsRepo(db)
  const knowledgeRepo = new KnowledgeRepo(db)

  const observation = obs.getById(input.observation_id)
  if (!observation) {
    return {
      content: [{ type: 'text' as const, text: `Error: Observation ${input.observation_id} not found.` }],
    }
  }

  // Check if pipeline mode is enabled (default: true)
  const pipelineEnabled = process.env.CC_MEM_PIPELINE_ENABLED !== 'false'

  if (pipelineEnabled) {
    // Use the new multi-stage pipeline
    return await runPipelineMode(db, llm, input.observation_id, observation)
  }

  // Fall back to legacy extraction
  return await runLegacyExtraction(db, llm, input, observation, knowledgeRepo)
}

/**
 * Run the new multi-stage pipeline
 */
async function runPipelineMode(
  db: Database,
  llm: LLMProvider,
  observationId: string,
  observation: any
) {
  try {
    const embeddingEngine = new EmbeddingEngine(llm, true)
    const embeddingStore = new EmbeddingStore(db)

    const result = await runPipeline(db, llm, embeddingEngine, embeddingStore, observationId)

    if (!result.success) {
      return {
        content: [{ type: 'text' as const, text: `Pipeline failed: ${result.reason}` }],
      }
    }

    if (result.action === 'skipped') {
      return {
        content: [{ type: 'text' as const, text: `Skipped: ${result.reason}` }],
      }
    }

    if (result.action === 'duplicate') {
      return {
        content: [{ type: 'text' as const, text: `Duplicate of existing knowledge: ${result.reason}` }],
      }
    }

    if (result.action === 'merged') {
      return {
        content: [{ type: 'text' as const, text: `Merged with existing knowledge: ${result.reason}` }],
      }
    }

    // action === 'created'
    const knowledgeRepo = new KnowledgeRepo(db)
    const createdKnowledge = knowledgeRepo.getById(result.knowledgeId!)

    if (createdKnowledge) {
      // Trigger verification (non-blocking)
      verifyKnowledgeEntry(llm, createdKnowledge, db).catch(() => {
        // Silently fail — don't break the extraction flow
      })
    }

    return {
      content: [{
        type: 'text' as const,
        text: JSON.stringify({
          id: result.knowledgeId,
          action: result.action,
          phases: result.phases.map((p) => `${p.name}:${p.status}`).join(', '),
        }),
      }],
    }
  } catch (e) {
    return {
      content: [{
        type: 'text' as const,
        text: `Pipeline execution failed: ${(e as Error).message}`,
      }],
    }
  }
}

/**
 * Run the legacy extraction (original implementation)
 */
async function runLegacyExtraction(
  db: Database,
  llm: LLMProvider,
  input: z.infer<typeof extractKnowledgeSchema>,
  observation: any,
  knowledgeRepo: KnowledgeRepo
) {
  // Get existing knowledge for dedup context
  const existingKnowledge = knowledgeRepo.listByProject(observation.project, {
    status: 'active',
  })

  try {
    const result = await llm.extractKnowledge(observation, existingKnowledge)

    if (result.action === 'skip') {
      return {
        content: [{ type: 'text' as const, text: `Skipped: ${result.reason}` }],
      }
    }

    if (result.action === 'duplicate') {
      return {
        content: [{ type: 'text' as const, text: `Duplicate of existing knowledge: ${result.existing_id}` }],
      }
    }

    // action === 'create'
    const id = uuidv7()
    knowledgeRepo.create({
      id,
      kind: result.kind,
      entity: result.entity,
      summary: result.summary,
      detail: result.detail,
      source_observation_id: input.observation_id,
      project: observation.project,
      created_at: new Date().toISOString(),
    })

    // Score utility (non-blocking)
    const content = `${result.kind}/${result.entity}: ${result.summary}\n${result.detail || ''}`
    llm.scoreUtility(content).then((score) => {
      knowledgeRepo.updateScore(id, score)
    }).catch(() => {
      // Silently fail — don't break the flow
    })

    // Trigger verification (non-blocking)
    const createdKnowledge = knowledgeRepo.getById(id)
    if (createdKnowledge) {
      verifyKnowledgeEntry(llm, createdKnowledge, db).catch(() => {
        // Silently fail — don't break the extraction flow
      })
    }

    return {
      content: [{
        type: 'text' as const,
        text: JSON.stringify({
          id,
          kind: result.kind,
          entity: result.entity,
          summary: result.summary,
        }),
      }],
    }
  } catch (e) {
    return {
      content: [{
        type: 'text' as const,
        text: `Knowledge extraction failed: ${(e as Error).message}`,
      }],
    }
  }
}
