import type { LLMProvider } from '../llm/provider.js'
import type { Observation } from '../db/observations.js'
import type { Knowledge, KnowledgeExtractionResult } from '../llm/provider.js'

const MAX_REFLECTION_ITERATIONS = 3

export interface ExtractorResult {
  result: KnowledgeExtractionResult
  reflection_iterations: number
}

/**
 * Review an extraction using the LLM's built-in verifyKnowledge.
 * Returns whether the extraction passed review and any feedback notes.
 */
async function reviewExtraction(
  llm: LLMProvider,
  observation: Observation,
  extraction: KnowledgeExtractionResult
): Promise<{ approved: boolean; feedback: string }> {
  if (extraction.action !== 'create') {
    return { approved: true, feedback: 'Non-create action, skipping review' }
  }

  const candidate: Knowledge = {
    id: '',
    kind: extraction.kind,
    entity: extraction.entity,
    summary: extraction.summary,
    detail: extraction.detail ?? null,
    source_observation_id: observation.id,
    status: 'active',
    project: observation.project,
    created_at: new Date().toISOString(),
    utility_score: 0,
    access_count: 0,
    last_accessed_at: null,
    score_updated_at: null,
    verification_status: 'unverified',
    verification_detail: null,
    feedback_score: 0,
    positive_feedback_count: 0,
    negative_feedback_count: 0,
  }

  const verification = await llm.verifyKnowledge(candidate, {
    title: observation.title,
    narrative: observation.narrative,
    facts: observation.facts,
  })

  return {
    approved: verification.passed,
    feedback: verification.notes,
  }
}

/**
 * Refine a rejected extraction by re-running extraction with feedback context.
 */
async function refineExtraction(
  llm: LLMProvider,
  observation: Observation,
  existingKnowledge: Knowledge[],
  _previousExtraction: KnowledgeExtractionResult,
  feedback: string
): Promise<KnowledgeExtractionResult> {
  // Re-extract with the reviewer feedback appended to the observation narrative
  const enrichedObservation: Observation = {
    ...observation,
    narrative: `${observation.narrative ?? ''}\n\nReviewer feedback for improvement: ${feedback}`,
  }
  return llm.extractKnowledge(enrichedObservation, existingKnowledge)
}

/**
 * Phase 3: Extract knowledge using LLM with a reflection loop.
 *
 * After initial extraction, the result is reviewed via verifyKnowledge.
 * If the review rejects it, the extraction is refined and re-reviewed,
 * up to MAX_REFLECTION_ITERATIONS times.
 */
export async function extractKnowledge(
  llm: LLMProvider,
  observation: Observation,
  existingKnowledge: Knowledge[]
): Promise<ExtractorResult> {
  let result = await llm.extractKnowledge(observation, existingKnowledge)
  let iterations = 0

  // Only reflect on 'create' actions; 'skip' and 'duplicate' are terminal
  if (result.action === 'create') {
    for (let i = 0; i < MAX_REFLECTION_ITERATIONS; i++) {
      const review = await reviewExtraction(llm, observation, result)
      iterations++

      if (review.approved) break

      result = await refineExtraction(llm, observation, existingKnowledge, result, review.feedback)

      // If refinement produced a non-create result, stop reflecting
      if (result.action !== 'create') break
    }
  }

  return { result, reflection_iterations: iterations }
}
