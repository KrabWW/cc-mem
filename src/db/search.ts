import type { Database } from './database.js'
import type { Observation } from './observations.js'

interface SearchOptions {
  limit?: number
  type?: string
  project?: string
  status?: string
  since?: string
  use_relative_ranking?: boolean
}

export interface SearchResult extends Observation {
  rank: number
  vectorSimilarity?: number
  finalScore?: number
  relativeScore?: number
}

export class SearchRepo {
  private db: Database
  private fts5Available: boolean | null = null

  constructor(db: Database) {
    this.db = db
  }

  private isFts5Available(): boolean {
    if (this.fts5Available !== null) return this.fts5Available
    try {
      const result = this.db.getDb().exec(
        "SELECT name FROM sqlite_master WHERE type='table' AND name='observations_fts'"
      )
      this.fts5Available = result[0]?.values.length > 0
    } catch {
      this.fts5Available = false
    }
    return this.fts5Available
  }

  search(query: string, options: SearchOptions = {}): SearchResult[] {
    const { limit = 10, type, project, status, since } = options

    let sql: string
    const params: (string | number)[] = []

    if (this.isFts5Available()) {
      sql = `
        SELECT o.*, fts.rank
        FROM observations_fts fts
        JOIN observations o ON o.rowid = fts.rowid
        WHERE observations_fts MATCH ?
      `
      params.push(query)
    } else {
      sql = `
        SELECT o.*, 0 AS rank
        FROM observations o
        WHERE (o.title LIKE ? OR o.narrative LIKE ? OR o.facts LIKE ? OR o.concepts LIKE ?)
      `
      const likeQuery = `%${query}%`
      params.push(likeQuery, likeQuery, likeQuery, likeQuery)
    }

    if (project) {
      sql += ' AND o.project = ?'
      params.push(project)
    }
    if (type) {
      sql += ' AND o.type = ?'
      params.push(type)
    }
    if (status) {
      sql += ' AND o.status = ?'
      params.push(status)
    }
    if (since) {
      sql += ' AND o.created_at > ?'
      params.push(since)
    }

    sql += ' ORDER BY rank, (0.8 + (MIN(IFNULL(o.utility_score, 5), 10) / 10.0) * 0.4) DESC LIMIT ?'
    params.push(limit)

    const result = this.db.getDb().exec(sql, params)
    if (!result[0]) return []

    return result[0].values.map((row: unknown[]) => {
      const obj: Record<string, unknown> = {}
      result[0].columns.forEach((col: string, i: number) => {
        obj[col] = row[i]
      })
      return obj as unknown as SearchResult
    })
  }

  /**
   * Hybrid search combining FTS5, vector similarity, and utility score
   * @param query - Search query text
   * @param queryEmbedding - Optional query embedding for vector search
   * @param options - Search options
   * @returns Array of results with combined scores
   */
  hybridSearch(
    query: string,
    queryEmbedding: number[] | null,
    options: SearchOptions = {}
  ): SearchResult[] {
    const { limit = 10, type, project, status, since, use_relative_ranking = true } = options

    // Step 1: Get FTS results
    const ftsResults = this.search(query, { limit: limit * 2, type, project, status, since })

    // Step 2: If no embedding provided, return FTS results only
    if (!queryEmbedding || queryEmbedding.length === 0) {
      return ftsResults.slice(0, limit)
    }

    // Step 3: Get vector similarities from embeddings table
    const embeddingData = this.getEmbeddingSimilarities(queryEmbedding, project)

    // Create a map for quick lookup
    const similarityMap = new Map<string, number>()
    for (const item of embeddingData) {
      similarityMap.set(item.targetId, item.similarity)
    }

    // Step 4: Combine scores
    const results: SearchResult[] = []
    for (const fts of ftsResults) {
      // For knowledge search, check if we have vector similarity
      const vectorSim = similarityMap.get(fts.id) ?? 0

      // Bounded importance: maps utility_score (1-10) to [0.8, 1.2]
      const utilityNorm = 0.8 + (Math.min(fts.utility_score ?? 5, 10) / 10) * 0.4

      // Feedback bonus: only positive feedback boosts search ranking
      const feedbackBonus = Math.max(0, (fts as unknown as Record<string, unknown>).feedback_score as number ?? 0) * 0.1

      // Normalize FTS rank (higher is better, typically 0-10+)
      const ftsNorm = Math.min(1, fts.rank / 10)

      // Combined scoring: FTS 50%, Vector 30%, Utility 20%, Feedback bonus
      const finalScore = ftsNorm * 0.5 + vectorSim * 0.3 + utilityNorm * 0.2 + feedbackBonus

      results.push({
        ...fts,
        vectorSimilarity: vectorSim,
        finalScore,
      })
    }

    // Sort by final score descending
    results.sort((a, b) => (b.finalScore ?? 0) - (a.finalScore ?? 0))

    // Apply group-relative normalization (GRPO-inspired) unless disabled
    const ranked = use_relative_ranking ? this.groupRelativeNormalize(results) : results

    return ranked.slice(0, limit)
  }

  /**
   * Get embedding similarities for knowledge items
   */
  private getEmbeddingSimilarities(
    queryEmbedding: number[],
    project?: string
  ): { targetId: string; similarity: number }[] {
    let sql = `
      SELECT e.target_id, e.embedding
      FROM embeddings e
      JOIN knowledge k ON e.target_id = k.id
      WHERE e.target_type = 'knowledge'
    `
    const params: (string | number)[] = []

    if (project) {
      sql += ' AND k.project = ?'
      params.push(project)
    }

    const result = this.db.getDb().exec(sql, params)
    if (!result[0]) return []

    const similarities: { targetId: string; similarity: number }[] = []

    for (const row of result[0].values) {
      const targetId = row[0] as string
      const embeddingJson = row[1] as string
      try {
        const embedding = JSON.parse(embeddingJson) as number[]
        const sim = this.cosineSimilarity(queryEmbedding, embedding)
        similarities.push({ targetId, similarity: sim })
      } catch {
        // Skip invalid embeddings
        continue
      }
    }

    return similarities
  }

  /**
   * Run search with multiple query strings, merge and deduplicate results.
   * Takes the best score for each unique result across all queries.
   */
  multiQuerySearch(
    queries: string[],
    queryEmbedding: number[] | null,
    options: SearchOptions = {}
  ): SearchResult[] {
    const { limit = 10 } = options

    // Run search for each query
    const allResults = new Map<string, SearchResult>()

    for (const query of queries) {
      const results = this.hybridSearch(query, queryEmbedding, { ...options, limit: limit * 2 })
      for (const result of results) {
        const existing = allResults.get(result.id)
        if (!existing) {
          allResults.set(result.id, result)
        } else {
          // Keep the one with the better finalScore
          const existingScore = existing.finalScore ?? 0
          const newScore = result.finalScore ?? 0
          if (newScore > existingScore) {
            allResults.set(result.id, result)
          }
        }
      }
    }

    // Sort by finalScore descending and return top N
    return Array.from(allResults.values())
      .sort((a, b) => (b.finalScore ?? 0) - (a.finalScore ?? 0))
      .slice(0, limit)
  }

  /**
   * Apply exploration/exploitation balance to search results.
   * Higher temperature introduces more randomization from lower-scored results.
   */
  applyExploration(results: SearchResult[], temperature: number = 0.1): SearchResult[] {
    if (temperature <= 0 || results.length <= 1) return results

    const exploitCount = Math.ceil(results.length * (1 - temperature))
    const exploitResults = results.slice(0, exploitCount)
    const explorePool = results.slice(exploitCount)

    const exploreCount = Math.ceil(explorePool.length * temperature)
    const exploreResults = explorePool
      .sort(() => Math.random() - 0.5)
      .slice(0, exploreCount)

    return [...exploitResults, ...exploreResults]
  }

  /**
   * Normalize scores within the result group to [0, 1] range (GRPO-inspired).
   * Makes rankings relative to the candidate set rather than using absolute scores.
   */
  private groupRelativeNormalize(results: SearchResult[]): SearchResult[] {
    if (results.length <= 1) return results
    const scores = results.map(r => r.finalScore ?? 0)
    const min = Math.min(...scores)
    const max = Math.max(...scores)
    const range = max - min || 1 // avoid div by zero
    return results.map(r => ({
      ...r,
      relativeScore: ((r.finalScore ?? 0) - min) / range,
      finalScore: r.finalScore // keep absolute score
    }))
  }

  /**
   * Compute cosine similarity between two vectors
   */
  private cosineSimilarity(a: number[], b: number[]): number {
    if (a.length !== b.length) return 0

    let dotProduct = 0
    let magA = 0
    let magB = 0

    for (let i = 0; i < a.length; i++) {
      dotProduct += a[i] * b[i]
      magA += a[i] * a[i]
      magB += b[i] * b[i]
    }

    magA = Math.sqrt(magA)
    magB = Math.sqrt(magB)

    if (magA === 0 || magB === 0) return 0
    return dotProduct / (magA * magB)
  }
}
