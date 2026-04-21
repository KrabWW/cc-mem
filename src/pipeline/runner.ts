import type { Database } from '../db/database.js'
import type { LLMProvider } from '../llm/provider.js'
import type { EmbeddingEngine } from '../embeddings/engine.js'
import type { EmbeddingStore } from '../embeddings/store.js'
import { v7 as uuidv7 } from 'uuid'
import { buildContext } from './context-builder.js'
import { retrieveExisting } from './retriever.js'
import { extractKnowledge, type ExtractorResult } from './extractor.js'
import { generateEmbedding, type EmbedderResult } from './embedder.js'
import { deduplicate, type DeduperResult } from './deduper.js'
import { decideMerge } from './merger.js'
import { persistKnowledge, updateKnowledge } from './persister.js'

export interface PipelineResult {
  success: boolean
  knowledgeId?: string
  action: 'created' | 'skipped' | 'duplicate' | 'merged'
  reason?: string
  phases: PipelinePhase[]
}

export interface PipelinePhase {
  name: string
  status: 'success' | 'skipped' | 'error'
  detail?: string
  duration: number
}

/**
 * Run the full knowledge extraction pipeline
 */
export async function runPipeline(
  db: Database,
  llm: LLMProvider,
  embeddingEngine: EmbeddingEngine,
  embeddingStore: EmbeddingStore,
  observationId: string
): Promise<PipelineResult> {
  const phases: PipelinePhase[] = []
  const logPhase = (name: string, fn: () => Promise<void>) => {
    return async () => {
      const start = Date.now()
      try {
        await fn()
        phases.push({
          name,
          status: 'success',
          duration: Date.now() - start,
        })
      } catch (e) {
        phases.push({
          name,
          status: 'error',
          detail: (e as Error).message,
          duration: Date.now() - start,
        })
        throw e
      }
    }
  }

  try {
    // Phase 1: Build context
    let contextData: Awaited<ReturnType<typeof buildContext>> | null = null
    await logPhase('context_builder', async () => {
      contextData = await buildContext(db, observationId)
    })()

    if (!contextData) {
      return {
        success: false,
        action: 'skipped',
        reason: 'Failed to build context',
        phases,
      }
    }

    // Phase 2: Retrieve existing knowledge
    let existingData: Awaited<ReturnType<typeof retrieveExisting>> | null = null
    await logPhase('retriever', async () => {
      existingData = await retrieveExisting(db, contextData!.observation.project)
    })()

    // Phase 3: Extract knowledge
    let extractionResult: ExtractorResult | null = null
    await logPhase('extractor', async () => {
      extractionResult = await extractKnowledge(
        llm,
        contextData!.observation,
        existingData!.existingKnowledge
      )
    })()

    if (!extractionResult) {
      return {
        success: false,
        action: 'skipped',
        reason: 'Extraction failed - no result',
        phases,
      }
    }

    const result = (extractionResult as ExtractorResult).result
    if (result.action !== 'create') {
      const mappedAction: 'skipped' | 'duplicate' = result.action === 'skip' ? 'skipped' : 'duplicate'
      return {
        success: true,
        action: mappedAction,
        reason: result.action === 'skip' ? result.reason : `Duplicate: ${result.existing_id}`,
        phases,
      }
    }

    // result.action === 'create'
    const { kind, entity, summary, detail } = result

    // Phase 4: Generate embedding
    let embeddingData: Awaited<ReturnType<typeof generateEmbedding>> | null = null
    await logPhase('embedder', async () => {
      embeddingData = await generateEmbedding(
        embeddingEngine,
        `${kind} ${entity} ${summary} ${detail || ''}`
      )
    })()

    // Phase 5: Deduplication
    let dedupeResult: Awaited<ReturnType<typeof deduplicate>> | null = null
    await logPhase('deduper', async () => {
      dedupeResult = await deduplicate(
        embeddingStore,
        embeddingEngine,
        contextData!.observation.project,
        kind,
        entity,
        summary,
        detail
      )
    })()

    // Handle exact duplicate
    if (dedupeResult!.isDuplicate) {
      return {
        success: true,
        action: 'duplicate',
        reason: `Duplicate of existing knowledge: ${dedupeResult!.duplicateId}`,
        phases,
      }
    }

    // Handle near-duplicate - decide whether to merge
    if (dedupeResult!.isNearDuplicate) {
      await logPhase('merger', async () => {
        const mergeResult = await decideMerge(llm, db, {
          kind,
          entity,
          summary,
          detail,
          existingId: dedupeResult!.nearDuplicateId!,
        })

        if (mergeResult.action === 'merge' && mergeResult.mergedKnowledge) {
          // Update existing knowledge with merged content
          updateKnowledge(db, embeddingStore, dedupeResult!.nearDuplicateId!, {
            kind: mergeResult.mergedKnowledge.kind,
            entity: mergeResult.mergedKnowledge.entity,
            summary: mergeResult.mergedKnowledge.summary,
            detail: mergeResult.mergedKnowledge.detail,
          })
          // Create a log entry
          logPipelinePhase(
            db,
            observationId,
            'merger',
            'success',
            `Merged into ${dedupeResult!.nearDuplicateId}: ${mergeResult.reason}`
          )
        }
      })()

      return {
        success: true,
        action: 'merged',
        reason: `Near-duplicate merged into ${dedupeResult!.nearDuplicateId}`,
        phases,
      }
    }

    // Phase 7: Persist new knowledge
    let persistResult: Awaited<ReturnType<typeof persistKnowledge>> | null = null
    await logPhase('persister', async () => {
      persistResult = await persistKnowledge(db, embeddingStore, {
        kind,
        entity,
        summary,
        detail,
        observationId,
        project: contextData!.observation.project,
        embedding: embeddingData?.embedding,
        embeddingModel: embeddingData?.model,
      })
    })()

    return {
      success: true,
      action: 'created',
      knowledgeId: persistResult!.knowledgeId,
      phases,
    }
  } catch (e) {
    return {
      success: false,
      action: 'skipped',
      reason: (e as Error).message,
      phases,
    }
  } finally {
    // Log all phases to pipeline_log
    for (const phase of phases) {
      logPipelinePhase(db, observationId, phase.name, phase.status, phase.detail)
    }
  }
}

/**
 * Log a pipeline phase to the database
 */
function logPipelinePhase(
  db: Database,
  observationId: string,
  phase: string,
  status: string,
  detail?: string
): void {
  try {
    const logId = uuidv7()
    db.getDb().run(
      'INSERT INTO pipeline_log (id, observation_id, phase, status, detail, created_at) VALUES (?, ?, ?, ?, ?, ?)',
      [logId, observationId, phase, status, detail ?? null, new Date().toISOString()]
    )
    db.persist()
  } catch {
    // Silently fail - don't break the pipeline
  }
}
