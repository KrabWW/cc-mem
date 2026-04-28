import type { Database } from './database.js'
import type { Knowledge } from '../llm/provider.js'
import { calculateCompactness, type KnowledgeQualitySignals } from '../scoring/scorer.js'

interface CreateKnowledgeInput {
  id: string
  kind: string
  entity: string
  summary: string
  detail?: string
  source_observation_id?: string
  project: string
  created_at: string
}

interface ListOptions {
  kind?: string
  entity?: string
  status?: string
  limit?: number
}

export class KnowledgeRepo {
  private db: Database

  constructor(db: Database) {
    this.db = db
  }

  create(input: CreateKnowledgeInput): void {
    const compactness = calculateCompactness(input.summary, input.detail)
    this.db.getDb().run(
      `INSERT INTO knowledge (id, kind, entity, summary, detail, source_observation_id, status, project, created_at, quality_compactness)
       VALUES (?, ?, ?, ?, ?, ?, 'active', ?, ?, ?)`,
      [
        input.id,
        input.kind,
        input.entity,
        input.summary,
        input.detail ?? null,
        input.source_observation_id ?? null,
        input.project,
        input.created_at,
        compactness,
      ]
    )
    this.db.persist()
  }

  getById(id: string): Knowledge | undefined {
    const result = this.db.getDb().exec('SELECT * FROM knowledge WHERE id = ?', [id])
    if (!result[0]?.values[0]) return undefined
    return this.mapRow(result[0].columns, result[0].values[0])
  }

  listByProject(project: string, options: ListOptions = {}): Knowledge[] {
    const { kind, entity, status, limit = 100 } = options
    let sql = 'SELECT * FROM knowledge WHERE project = ?'
    const params: (string | number)[] = [project]

    if (kind) { sql += ' AND kind = ?'; params.push(kind) }
    if (entity) { sql += ' AND entity = ?'; params.push(entity) }
    if (status) { sql += ' AND status = ?'; params.push(status) }

    sql += ' ORDER BY created_at DESC LIMIT ?'
    params.push(limit)

    const result = this.db.getDb().exec(sql, params)
    if (!result[0]) return []
    return result[0].values.map((row: unknown[]) => this.mapRow(result[0].columns, row))
  }

  listBySourceObservation(observationId: string): Knowledge[] {
    const result = this.db.getDb().exec(
      'SELECT * FROM knowledge WHERE source_observation_id = ?',
      [observationId]
    )
    if (!result[0]) return []
    return result[0].values.map((row: unknown[]) => this.mapRow(result[0].columns, row))
  }

  updateStatus(id: string, status: 'active' | 'deprecated'): void {
    this.db.getDb().run('UPDATE knowledge SET status = ? WHERE id = ?', [status, id])
    this.db.persist()
  }

  incrementAccess(id: string): void {
    this.db.getDb().run(
      'UPDATE knowledge SET access_count = access_count + 1, last_accessed_at = ? WHERE id = ?',
      [new Date().toISOString(), id]
    )
    this.db.persist()
  }

  updateScore(id: string, score: number): void {
    this.db.getDb().run(
      'UPDATE knowledge SET utility_score = ?, score_updated_at = ? WHERE id = ?',
      [score, new Date().toISOString(), id]
    )
    this.db.persist()
  }

  listLowScore(threshold: number, daysSinceAccess: number): Knowledge[] {
    const cutoff = new Date(Date.now() - daysSinceAccess * 86_400_000).toISOString()
    const result = this.db.getDb().exec(
      'SELECT * FROM knowledge WHERE utility_score <= ? AND (last_accessed_at IS NULL OR last_accessed_at < ?) AND status != ?',
      [threshold, cutoff, 'deprecated']
    )
    if (!result[0]) return []
    return result[0].values.map((row: unknown[]) => this.mapRow(result[0].columns, row))
  }

  updateVerification(id: string, status: string, detail: string | null): void {
    this.db.getDb().run(
      'UPDATE knowledge SET verification_status = ?, verification_detail = ? WHERE id = ?',
      [status, detail, id]
    )
    this.db.persist()
  }

  updateQualitySignals(id: string, signals: KnowledgeQualitySignals): void {
    this.db.getDb().run(
      `UPDATE knowledge SET quality_relevance = ?, quality_durability = ?, quality_compactness = ?, quality_uniqueness = ? WHERE id = ?`,
      [signals.relevanceScore, signals.durabilityScore, signals.compactnessScore, signals.uniquenessScore, id]
    )
    this.db.persist()
  }

  updateFields(id: string, fields: Partial<Pick<Knowledge, 'kind' | 'entity' | 'summary' | 'detail'>>): void {
    const sets: string[] = []
    const params: unknown[] = []
    if (fields.kind !== undefined) { sets.push('kind = ?'); params.push(fields.kind) }
    if (fields.entity !== undefined) { sets.push('entity = ?'); params.push(fields.entity) }
    if (fields.summary !== undefined) { sets.push('summary = ?'); params.push(fields.summary) }
    if (fields.detail !== undefined) { sets.push('detail = ?'); params.push(fields.detail) }
    if (sets.length === 0) return
    params.push(id)
    this.db.getDb().run(`UPDATE knowledge SET ${sets.join(', ')} WHERE id = ?`, params as string[])
    this.db.persist()
  }

  applyFeedback(id: string, signal: 'positive' | 'negative'): void {
    const knowledge = this.getById(id)
    if (!knowledge) return

    const currentFeedback = knowledge.feedback_score ?? 0
    const currentPositive = knowledge.positive_feedback_count ?? 0
    const currentNegative = knowledge.negative_feedback_count ?? 0
    const currentUtility = knowledge.utility_score ?? 5

    let newFeedback: number
    let newPositive: number
    let newNegative: number
    let newUtility: number

    if (signal === 'positive') {
      newFeedback = Math.min(5.0, currentFeedback + 0.5)
      newPositive = currentPositive + 1
      newNegative = currentNegative
      newUtility = Math.min(10, currentUtility + Math.min(1.0, 0.1 * newPositive))
    } else {
      newFeedback = Math.max(-5.0, currentFeedback - 0.3)
      newPositive = currentPositive
      newNegative = currentNegative + 1
      newUtility = Math.max(1, currentUtility - 0.2)
    }

    this.db.getDb().run(
      `UPDATE knowledge SET feedback_score = ?, positive_feedback_count = ?, negative_feedback_count = ?, utility_score = ?, score_updated_at = ? WHERE id = ?`,
      [newFeedback, newPositive, newNegative, Math.round(newUtility), new Date().toISOString(), id]
    )
    this.db.persist()
  }

  delete(id: string): void {
    this.db.getDb().run('DELETE FROM knowledge WHERE id = ?', [id])
    this.db.persist()
  }

  private mapRow(columns: string[], values: unknown[]): Knowledge {
    const obj: Record<string, unknown> = {}
    columns.forEach((col, i) => { obj[col] = values[i] })
    return obj as unknown as Knowledge
  }
}
