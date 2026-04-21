const VOCAB_SIZE = 256

/**
 * Simple hash function for bucketing tokens
 */
function hashToken(token: string): number {
  let hash = 0
  for (let i = 0; i < token.length; i++) {
    const char = token.charCodeAt(i)
    hash = ((hash << 5) - hash) + char
    hash = hash & hash // Convert to 32bit integer
  }
  return Math.abs(hash) % VOCAB_SIZE
}

/**
 * Tokenize text by splitting on whitespace and punctuation
 */
function tokenize(text: string): string[] {
  return text
    .toLowerCase()
    .split(/[\s\p{P}\p{S}]+/u)
    .filter((t) => t.length > 0)
}

/**
 * L2 normalize a vector
 */
function l2Normalize(vec: number[]): number[] {
  const magnitude = Math.sqrt(vec.reduce((sum, val) => sum + val * val, 0))
  if (magnitude === 0) return vec
  return vec.map((v) => v / magnitude)
}

/**
 * Generate a local bag-of-words embedding as a fallback
 * @param text - Input text to embed
 * @returns 256-dimensional normalized frequency vector
 */
export function localEmbed(text: string): number[] {
  const tokens = tokenize(text)
  const vector = new Array(VOCAB_SIZE).fill(0)

  // Build frequency vector
  for (const token of tokens) {
    const bucket = hashToken(token)
    vector[bucket]++
  }

  return l2Normalize(vector)
}

/**
 * Compute cosine similarity between two vectors
 * @param a - First vector
 * @param b - Second vector
 * @returns Similarity score between -1 and 1 (typically 0 to 1 for our normalized vectors)
 */
export function cosineSimilarity(a: number[], b: number[]): number {
  if (a.length !== b.length) {
    throw new Error(`Vector dimension mismatch: ${a.length} != ${b.length}`)
  }

  let dotProduct = 0
  for (let i = 0; i < a.length; i++) {
    dotProduct += a[i] * b[i]
  }

  // Vectors are already L2 normalized, so dot product is the cosine similarity
  return Math.max(-1, Math.min(1, dotProduct))
}
