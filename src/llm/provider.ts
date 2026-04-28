export interface ExtractedObservation {
  type: string
  title: string
  narrative: string
  facts: string[]
  concepts: string[]
  files_read: string[]
  files_modified: string[]
}

export interface SessionSummary {
  request: string
  investigated: string[]
  learned: string[]
  completed: string[]
  next_steps: string[]
}

export interface Knowledge {
  id: string
  kind: string
  entity: string
  summary: string
  detail: string | null
  source_observation_id: string | null
  status: string
  project: string
  created_at: string
  utility_score: number
  access_count: number
  last_accessed_at: string | null
  score_updated_at: string | null
  verification_status: string
  verification_detail: string | null
  feedback_score: number
  positive_feedback_count: number
  negative_feedback_count: number
}

export interface KnowledgeExtractionInput {
  title?: string
  narrative?: string | null
  facts?: string | null
  concepts?: string | null
  project?: string
  kind?: string
  entity?: string
  summary?: string
  detail?: string | null
}

export type KnowledgeExtractionResult =
  | { action: 'create'; kind: string; entity: string; summary: string; detail?: string }
  | { action: 'skip'; reason: string }
  | { action: 'duplicate'; existing_id: string }

export interface VerificationResult {
  passed: boolean
  checks: {
    factual_accuracy: boolean
    no_hallucination: boolean
    completeness: boolean
  }
  notes: string
}

export interface LLMProvider {
  extractObservation(
    rawContext: string
  ): Promise<ExtractedObservation | { skip: true }>
  summarizeSession(observationsText: string): Promise<SessionSummary>
  extractKnowledge(observation: KnowledgeExtractionInput, existingKnowledge: Knowledge[]): Promise<KnowledgeExtractionResult>
  verifyKnowledge(knowledge: Knowledge, sourceObservation: { title: string; narrative: string | null; facts: string | null }): Promise<VerificationResult>
  scoreUtility(content: string): Promise<number>
  embed(text: string): Promise<number[]>
}
