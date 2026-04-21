import type { Database } from '../db/database.js'
import type { EmbeddingStore } from '../embeddings/store.js'
import { v7 as uuidv7 } from 'uuid'
import { KnowledgeRepo } from '../db/knowledge.js'

export interface PersistInput {
  kind: string
  entity: string
  summary: string
  detail?: string
  observationId: string
  project: string
  embedding?: number[]
  embeddingModel?: string
}

export interface PersisterResult {
  knowledgeId: string
  embeddingId?: string
}

/**
 * Phase 7: Persist knowledge and optionally store embedding
 */
export async function persistKnowledge(
  db: Database,
  embeddingStore: EmbeddingStore,
  input: PersistInput
): Promise<PersisterResult> {
  const knowledgeId = uuidv7()
  const knowledgeRepo = new KnowledgeRepo(db)

  // Create knowledge record
  knowledgeRepo.create({
    id: knowledgeId,
    kind: input.kind,
    entity: input.entity,
    summary: input.summary,
    detail: input.detail,
    source_observation_id: input.observationId,
    project: input.project,
    created_at: new Date().toISOString(),
  })

  // Store embedding if provided
  let embeddingId: string | undefined
  if (input.embedding && input.embedding.length > 0) {
    embeddingId = uuidv7()
    embeddingStore.create({
      id: embeddingId,
      targetType: 'knowledge',
      targetId: knowledgeId,
      embedding: input.embedding,
      model: input.embeddingModel || 'unknown',
    })
  }

  return { knowledgeId, embeddingId }
}

/**
 * Update existing knowledge with merged content
 */
export function updateKnowledge(
  db: Database,
  embeddingStore: EmbeddingStore,
  knowledgeId: string,
  updates: {
    kind?: string
    entity?: string
    summary?: string
    detail?: string
  }
): void {
  const knowledgeRepo = new KnowledgeRepo(db)
  knowledgeRepo.updateFields(knowledgeId, updates)

  // Delete old embedding so it gets regenerated on next search
  embeddingStore.deleteByTarget('knowledge', knowledgeId)
}
