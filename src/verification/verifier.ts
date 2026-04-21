import type { LLMProvider, Knowledge } from '../llm/provider.js'
import type { Database } from '../db/database.js'
import { KnowledgeRepo } from '../db/knowledge.js'
import { ObservationsRepo } from '../db/observations.js'

export async function verifyKnowledgeEntry(
  llm: LLMProvider,
  knowledge: Knowledge,
  db: Database
): Promise<{ status: string; detail: string }> {
  // Check if knowledge has a source observation
  if (!knowledge.source_observation_id) {
    const detail = JSON.stringify({
      passed: false,
      checks: { factual_accuracy: false, no_hallucination: false, completeness: false },
      notes: 'No source observation to verify against',
    })
    const knowledgeRepo = new KnowledgeRepo(db)
    knowledgeRepo.updateVerification(knowledge.id, 'needs_review', detail)
    return { status: 'needs_review', detail }
  }

  // Look up source observation
  const obsRepo = new ObservationsRepo(db)
  const sourceObservation = obsRepo.getById(knowledge.source_observation_id)

  if (!sourceObservation) {
    const detail = JSON.stringify({
      passed: false,
      checks: { factual_accuracy: false, no_hallucination: false, completeness: false },
      notes: `Source observation ${knowledge.source_observation_id} not found`,
    })
    const knowledgeRepo = new KnowledgeRepo(db)
    knowledgeRepo.updateVerification(knowledge.id, 'needs_review', detail)
    return { status: 'needs_review', detail }
  }

  // Run LLM verification
  const result = await llm.verifyKnowledge(knowledge, {
    title: sourceObservation.title,
    narrative: sourceObservation.narrative,
    facts: sourceObservation.facts,
  })

  // Determine status based on verification results
  const status = result.passed ? 'verified' : 'needs_review'
  const detail = JSON.stringify(result)

  // Store result
  const knowledgeRepo = new KnowledgeRepo(db)
  knowledgeRepo.updateVerification(knowledge.id, status, detail)

  // Auto-approve logic: if verification passed and utility_score is high enough
  if (status === 'verified') {
    const autoApproveThreshold = Number(process.env.CC_MEM_AUTO_APPROVE_THRESHOLD) || 8
    if (knowledge.utility_score >= autoApproveThreshold) {
      // Update status to active if it's currently pending
      if (knowledge.status !== 'active') {
        knowledgeRepo.updateStatus(knowledge.id, 'active')
      }
    }
  }

  return { status, detail }
}
