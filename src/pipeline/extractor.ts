import type { LLMProvider } from '../llm/provider.js'
import type { Observation } from '../db/observations.js'
import type { Knowledge } from '../llm/provider.js'
import type { KnowledgeExtractionResult } from '../llm/provider.js'

export interface ExtractorResult {
  result: KnowledgeExtractionResult
}

/**
 * Phase 3: Extract knowledge using LLM
 */
export async function extractKnowledge(
  llm: LLMProvider,
  observation: Observation,
  existingKnowledge: Knowledge[]
): Promise<ExtractorResult> {
  const result = await llm.extractKnowledge(observation, existingKnowledge)
  return { result }
}
