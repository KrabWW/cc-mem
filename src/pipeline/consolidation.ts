import { v7 as uuidv7 } from 'uuid'
import type { Database } from '../db/database.js'
import type { LLMProvider } from '../llm/provider.js'
import { WorkingMemoryRepo, type WorkingMemoryEntry } from '../db/working-memory.js'
import { ObservationsRepo } from '../db/observations.js'
import { KnowledgeRepo } from '../db/knowledge.js'
import { runPipeline } from './runner.js'
import { EmbeddingEngine } from '../embeddings/engine.js'
import { EmbeddingStore } from '../embeddings/store.js'

export interface ConsolidationResult {
  promoted: number
  ids: string[]
  errors: string[]
}

/**
 * Consolidate high-importance working memory entries into observations.
 * Working memory items with importance >= threshold are promoted to observations.
 */
export function consolidateWorkingToObservation(
  db: Database,
  sessionId: string,
  threshold = 0.7
): ConsolidationResult {
  const wmRepo = new WorkingMemoryRepo(db)
  const obsRepo = new ObservationsRepo(db)

  const entries = wmRepo.getBySession(sessionId)
  const candidates = entries.filter((e) => e.importance >= threshold)

  if (candidates.length === 0) {
    return { promoted: 0, ids: [], errors: [] }
  }

  const ids: string[] = []
  const errors: string[] = []

  for (const entry of candidates) {
    const obsId = uuidv7()
    const result = obsRepo.create({
      id: obsId,
      session_id: sessionId,
      type: 'consolidated',
      title: truncateTitle(entry.content),
      narrative: entry.content,
      project: extractProject(sessionId),
      created_at: new Date().toISOString(),
    })

    if (result === 'created') {
      wmRepo.delete(entry.id)
      ids.push(obsId)
    } else {
      errors.push(`Duplicate skipped: ${entry.id}`)
    }
  }

  return { promoted: ids.length, ids, errors }
}

/**
 * Consolidate an observation into knowledge if it meets quality thresholds.
 * Requires access_count >= 3 or utility_score >= 7.
 */
export async function consolidateObservationToKnowledge(
  db: Database,
  llm: LLMProvider,
  observationId: string
): Promise<{ eligible: boolean; result?: import('./runner.js').PipelineResult; reason?: string }> {
  const obsRepo = new ObservationsRepo(db)
  const observation = obsRepo.getById(observationId)

  if (!observation) {
    return { eligible: false, reason: `Observation ${observationId} not found` }
  }

  if (observation.access_count < 3 && observation.utility_score < 7) {
    return {
      eligible: false,
      reason: `Not eligible: access_count=${observation.access_count} (need >=3), utility_score=${observation.utility_score} (need >=7)`,
    }
  }

  // Run the full knowledge extraction pipeline
  const embeddingEngine = new EmbeddingEngine(llm, true)
  const embeddingStore = new EmbeddingStore(db)

  const result = await runPipeline(db, llm, embeddingEngine, embeddingStore, observationId)
  return { eligible: true, result }
}

/**
 * Activate relevant knowledge into working memory for the current session.
 * Searches knowledge by query and loads top matches into working memory.
 */
export function activateKnowledgeToWorking(
  db: Database,
  project: string,
  sessionId: string,
  query: string,
  topK = 3
): ConsolidationResult {
  const wmRepo = new WorkingMemoryRepo(db)
  const results = searchKnowledge(db, query, project, topK)

  if (results.length === 0) {
    return { promoted: 0, ids: [], errors: [] }
  }

  const ids: string[] = []
  const errors: string[] = []

  for (const knowledge of results) {
    const content = formatKnowledgeContent(knowledge)
    const entry = wmRepo.create(sessionId, content, 120, 0.8)
    ids.push(entry.id)
  }

  return { promoted: ids.length, ids, errors }
}

function truncateTitle(content: string): string {
  const firstLine = content.split('\n')[0] ?? content
  return firstLine.length > 120 ? firstLine.slice(0, 117) + '...' : firstLine
}

function extractProject(sessionId: string): string {
  // Try to extract project from env, fall back to session-based default
  return process.env.CC_MEM_PROJECT || `project-${sessionId.slice(0, 8)}`
}

function formatKnowledgeContent(knowledge: Record<string, unknown>): string {
  const parts = [
    `[Activated Knowledge] ${knowledge.kind}/${knowledge.entity}`,
    `Summary: ${knowledge.summary}`,
  ]
  if (knowledge.detail) {
    parts.push(`Detail: ${knowledge.detail}`)
  }
  return parts.join('\n')
}

function searchKnowledge(
  db: Database,
  query: string,
  project: string,
  limit: number
): Record<string, unknown>[] {
  const likeQuery = `%${query}%`

  let sql = `SELECT * FROM knowledge WHERE (summary LIKE ? OR detail LIKE ? OR kind LIKE ? OR entity LIKE ?) AND status = 'active'`
  const params: (string | number)[] = [likeQuery, likeQuery, likeQuery, likeQuery]

  if (project) {
    sql += ' AND project = ?'
    params.push(project)
  }

  sql += ' ORDER BY utility_score DESC, access_count DESC LIMIT ?'
  params.push(limit)

  const result = db.getDb().exec(sql, params)
  if (!result[0]) return []

  return result[0].values.map((row: unknown[]) => {
    const obj: Record<string, unknown> = {}
    result[0].columns.forEach((col: string, i: number) => {
      obj[col] = row[i]
    })
    return obj
  })
}
