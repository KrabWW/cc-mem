import type { EmbeddingEngine } from '../embeddings/engine.js'

export interface EmbedderResult {
  embedding: number[]
  model: string
}

/**
 * Phase 4: Generate embedding for semantic search
 * Skips if embeddings are disabled
 */
export async function generateEmbedding(
  embeddingEngine: EmbeddingEngine,
  text: string
): Promise<EmbedderResult> {
  const result = await embeddingEngine.embed(text)
  return { embedding: result.vector, model: result.model }
}
