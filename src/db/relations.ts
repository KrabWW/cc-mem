import { v7 as uuidv7 } from 'uuid'
import type { Database } from './database.js'

export interface KnowledgeRelation {
  id: string
  source_id: string
  target_id: string
  relation_type: string
  strength: number
  created_at: string
}

const VALID_RELATION_TYPES = ['related_to', 'depends_on', 'contradicts', 'refines', 'extends'] as const
type RelationType = (typeof VALID_RELATION_TYPES)[number]

export class RelationsRepo {
  private db: Database

  constructor(db: Database) {
    this.db = db
  }

  create(sourceId: string, targetId: string, relationType: string, strength = 1.0): KnowledgeRelation {
    if (!VALID_RELATION_TYPES.includes(relationType as RelationType)) {
      throw new Error(`Invalid relation_type: ${relationType}. Must be one of: ${VALID_RELATION_TYPES.join(', ')}`)
    }
    const id = uuidv7()
    const now = new Date().toISOString()
    this.db.getDb().run(
      'INSERT INTO knowledge_relations (id, source_id, target_id, relation_type, strength, created_at) VALUES (?, ?, ?, ?, ?, ?)',
      [id, sourceId, targetId, relationType, strength, now]
    )
    this.db.persist()
    return { id, source_id: sourceId, target_id: targetId, relation_type: relationType, strength, created_at: now }
  }

  getBySource(sourceId: string): KnowledgeRelation[] {
    const result = this.db.getDb().exec(
      'SELECT * FROM knowledge_relations WHERE source_id = ? ORDER BY created_at DESC',
      [sourceId]
    )
    if (!result[0]) return []
    return result[0].values.map((row) => this.mapRow(result[0].columns, row))
  }

  getByTarget(targetId: string): KnowledgeRelation[] {
    const result = this.db.getDb().exec(
      'SELECT * FROM knowledge_relations WHERE target_id = ? ORDER BY created_at DESC',
      [targetId]
    )
    if (!result[0]) return []
    return result[0].values.map((row) => this.mapRow(result[0].columns, row))
  }

  getRelated(knowledgeId: string, depth = 1): KnowledgeRelation[] {
    const allRelations: KnowledgeRelation[] = []
    const visited = new Set<string>()
    let currentIds = [knowledgeId]

    for (let hop = 0; hop < depth; hop++) {
      const nextIds: string[] = []
      for (const id of currentIds) {
        if (visited.has(id)) continue
        visited.add(id)

        const outgoing = this.getBySource(id)
        const incoming = this.getByTarget(id)

        for (const rel of outgoing) {
          allRelations.push(rel)
          if (!visited.has(rel.target_id)) nextIds.push(rel.target_id)
        }
        for (const rel of incoming) {
          allRelations.push(rel)
          if (!visited.has(rel.source_id)) nextIds.push(rel.source_id)
        }
      }
      currentIds = nextIds
    }

    // Deduplicate by id
    const seen = new Set<string>()
    return allRelations.filter((r) => {
      if (seen.has(r.id)) return false
      seen.add(r.id)
      return true
    })
  }

  delete(id: string): boolean {
    this.db.getDb().run('DELETE FROM knowledge_relations WHERE id = ?', [id])
    const changes = this.db.getDb().getRowsModified()
    this.db.persist()
    return changes > 0
  }

  deleteByKnowledge(knowledgeId: string): number {
    const result = this.db.getDb().exec(
      'SELECT COUNT(*) FROM knowledge_relations WHERE source_id = ? OR target_id = ?',
      [knowledgeId, knowledgeId]
    )
    const count = (result[0]?.values[0]?.[0] as number) ?? 0
    this.db.getDb().run(
      'DELETE FROM knowledge_relations WHERE source_id = ? OR target_id = ?',
      [knowledgeId, knowledgeId]
    )
    this.db.persist()
    return count
  }

  private mapRow(columns: string[], values: unknown[]): KnowledgeRelation {
    const obj: Record<string, unknown> = {}
    columns.forEach((col, i) => { obj[col] = values[i] })
    return obj as unknown as KnowledgeRelation
  }
}
