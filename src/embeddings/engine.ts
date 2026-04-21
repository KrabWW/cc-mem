import type { LLMProvider } from '../llm/provider.js'
import { localEmbed, cosineSimilarity } from './local-embedder.js'

export interface EmbeddingResult {
  vector: number[]
  model: string
}

/**
 * Embedding engine with API and local fallback support
 */
export class EmbeddingEngine {
  private llm: LLMProvider
  private useLocalFallback: boolean
  private embeddingEnabled: boolean

  constructor(llm: LLMProvider, useLocalFallback = true) {
    this.llm = llm
    this.useLocalFallback = useLocalFallback
    // Check if embeddings are explicitly disabled via env var
    this.embeddingEnabled = process.env.CC_MEM_EMBEDDING_ENABLED !== 'false'
  }

  /**
   * Generate an embedding for the given text
   * @param text - Input text to embed
   * @returns Embedding vector and model name
   */
  async embed(text: string): Promise<EmbeddingResult> {
    if (!this.embeddingEnabled) {
      // Use local fallback if embeddings are disabled
      return { vector: localEmbed(text), model: 'local-bow-256' }
    }

    try {
      const vector = await this.llm.embed(text)
      return { vector, model: 'api' }
    } catch (e) {
      if (this.useLocalFallback) {
        // Silently fall back to local BOW on API failure
        return { vector: localEmbed(text), model: 'local-bow-256' }
      }
      throw new Error(`Embedding generation failed: ${(e as Error).message}`)
    }
  }

  /**
   * Compute cosine similarity between two vectors
   */
  static cosineSimilarity = cosineSimilarity
}
