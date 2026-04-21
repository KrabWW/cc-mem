import type { Database } from '../db/database.js'
import type { Knowledge } from '../llm/provider.js'
import { KnowledgeRepo } from '../db/knowledge.js'

export interface RetrieverResult {
  existingKnowledge: Knowledge[]
}

/**
 * Phase 2: Retrieve existing knowledge for deduplication context
 */
export async function retrieveExisting(
  db: Database,
  project: string
): Promise<RetrieverResult> {
  const knowledgeRepo = new KnowledgeRepo(db)
  const existingKnowledge = knowledgeRepo.listByProject(project, {
    status: 'active',
    limit: 100,
  })

  return { existingKnowledge }
}
