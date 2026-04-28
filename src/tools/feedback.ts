import { z } from 'zod'
import type { Database } from '../db/database.js'
import { KnowledgeRepo } from '../db/knowledge.js'

export const feedbackKnowledgeSchema = z.object({
  knowledge_id: z.string(),
  signal: z.enum(['positive', 'negative']),
  reason: z.string().optional(),
})

export function feedbackKnowledge(
  db: Database,
  input: z.infer<typeof feedbackKnowledgeSchema>
) {
  const knowledgeRepo = new KnowledgeRepo(db)

  const existing = knowledgeRepo.getById(input.knowledge_id)
  if (!existing) {
    return {
      content: [{ type: 'text' as const, text: `Error: Knowledge ${input.knowledge_id} not found.` }],
    }
  }

  knowledgeRepo.applyFeedback(input.knowledge_id, input.signal)

  const updated = knowledgeRepo.getById(input.knowledge_id)
  const reasonStr = input.reason ? ` — ${input.reason}` : ''

  return {
    content: [{
      type: 'text' as const,
      text: [
        `Feedback (${input.signal}) applied to knowledge ${input.knowledge_id}${reasonStr}`,
        `  feedback_score: ${updated?.feedback_score ?? 0}`,
        `  utility_score: ${updated?.utility_score ?? 5}`,
        `  positive_count: ${updated?.positive_feedback_count ?? 0}`,
        `  negative_count: ${updated?.negative_feedback_count ?? 0}`,
      ].join('\n'),
    }],
  }
}
