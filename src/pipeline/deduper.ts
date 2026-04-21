import type { EmbeddingStore } from '../embeddings/store.js'
import { contentHash } from '../utils/hash.js'
import { EmbeddingEngine } from '../embeddings/engine.js'

export interface DeduperResult {
  isDuplicate: boolean
  duplicateId?: string
  isNearDuplicate: boolean
  nearDuplicateId?: string
  similarity: number
}

const DUPLICATE_THRESHOLD = 0.92
const NEAR_DUPLICATE_THRESHOLD = 0.85

/**
 * Phase 5: Deduplication using hash and vector similarity
 */
export async function deduplicate(
  embeddingStore: EmbeddingStore,
  embeddingEngine: EmbeddingEngine,
  project: string,
  kind: string,
  entity: string,
  summary: string,
  detail?: string
): Promise<DeduperResult> {
  // First, check for exact duplicates via content hash
  const hashText = `${kind}:${entity}:${summary}:${detail || ''}`
  const contentHashValue = contentHash(hashText, hashText)

  // Get similar embeddings
  const embedResult = await embeddingEngine.embed(`${kind} ${entity} ${summary} ${detail || ''}`)
  const similar = embeddingStore.searchSimilar(embedResult.vector, 'knowledge', 5, project)

  // Check for duplicates using vector similarity
  for (const item of similar) {
    if (item.similarity >= DUPLICATE_THRESHOLD) {
      return {
        isDuplicate: true,
        duplicateId: item.targetId,
        isNearDuplicate: false,
        similarity: item.similarity,
      }
    }
  }

  // Check for near-duplicates (may need LLM merge decision)
  for (const item of similar) {
    if (item.similarity >= NEAR_DUPLICATE_THRESHOLD) {
      return {
        isDuplicate: false,
        isNearDuplicate: true,
        nearDuplicateId: item.targetId,
        similarity: item.similarity,
      }
    }
  }

  return {
    isDuplicate: false,
    isNearDuplicate: false,
    similarity: 0,
  }
}
