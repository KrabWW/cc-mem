import type { Database } from '../db/database.js'
import { cosineSimilarity } from './local-embedder.js'

export interface EmbeddingRecord {
  id: string
  targetType: string
  targetId: string
  embedding: number[]
  model: string
  createdAt: string
}

interface CreateEmbeddingInput {
  id: string
  targetType: string
  targetId: string
  embedding: number[]
  model: string
}

interface SimilarResult {
  targetId: string
  similarity: number
}

/**
 * Embedding store for CRUD operations and vector similarity search
 */
export class EmbeddingStore {
  private db: Database

  constructor(db: Database) {
    this.db = db
  }

  /**
   * Create a new embedding record
   */
  create(input: CreateEmbeddingInput): void {
    this.db.getDb().run(
      `INSERT INTO embeddings (id, target_type, target_id, embedding, model, created_at)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [
        input.id,
        input.targetType,
        input.targetId,
        JSON.stringify(input.embedding),
        input.model,
        new Date().toISOString(),
      ]
    )
    this.db.persist()
  }

  /**
   * Get embedding by target type and ID
   */
  getByTarget(targetType: string, targetId: string): EmbeddingRecord | undefined {
    const result = this.db.getDb().exec(
      'SELECT * FROM embeddings WHERE target_type = ? AND target_id = ?',
      [targetType, targetId]
    )
    if (!result[0]?.values[0]) return undefined
    return this.mapRow(result[0].columns, result[0].values[0])
  }

  /**
   * Search for similar embeddings by vector similarity
   * @param queryEmbedding - Query vector
   * @param targetType - Filter by target type (e.g., 'knowledge', 'observation')
   * @param limit - Maximum number of results
   * @param project - Optional project filter
   * @returns Array of { targetId, similarity } sorted by similarity descending
   */
  searchSimilar(
    queryEmbedding: number[],
    targetType: string,
    limit = 10,
    project?: string
  ): SimilarResult[] {
    const sql = project
      ? `SELECT e.target_id, e.embedding
         FROM embeddings e
         JOIN knowledge k ON e.target_id = k.id
         WHERE e.target_type = ? AND k.project = ?`
      : 'SELECT target_id, embedding FROM embeddings WHERE target_type = ?'

    const params = project ? [targetType, project] : [targetType]

    const result = this.db.getDb().exec(sql, params)
    if (!result[0]) return []

    const similarities: SimilarResult[] = []

    for (const row of result[0].values) {
      const targetId = row[0] as string
      const embeddingJson = row[1] as string
      try {
        const embedding = JSON.parse(embeddingJson) as number[]
        const sim = cosineSimilarity(queryEmbedding, embedding)
        similarities.push({ targetId, similarity: sim })
      } catch {
        // Skip invalid embeddings
        continue
      }
    }

    // Sort by similarity descending and return top N
    return similarities.sort((a, b) => b.similarity - a.similarity).slice(0, limit)
  }

  /**
   * Delete embeddings by target
   */
  deleteByTarget(targetType: string, targetId: string): void {
    this.db.getDb().run(
      'DELETE FROM embeddings WHERE target_type = ? AND target_id = ?',
      [targetType, targetId]
    )
    this.db.persist()
  }

  /**
   * Delete embedding by ID
   */
  delete(id: string): void {
    this.db.getDb().run('DELETE FROM embeddings WHERE id = ?', [id])
    this.db.persist()
  }

  private mapRow(columns: string[], values: unknown[]): EmbeddingRecord {
    const obj: Record<string, unknown> = {}
    columns.forEach((col, i) => {
      obj[col] = col === 'embedding' ? JSON.parse(values[i] as string) : values[i]
    })
    return obj as unknown as EmbeddingRecord
  }
}
