import { z } from 'zod'
import type { Database } from '../db/database.js'
import { KnowledgeRepo } from '../db/knowledge.js'
import type { LLMProvider } from '../llm/provider.js'
import { verifyKnowledgeEntry } from '../verification/verifier.js'

export const verifyKnowledgeSchema = z.object({
  knowledge_id: z.string(),
})

export async function verifyKnowledge(
  db: Database,
  llm: LLMProvider,
  input: z.infer<typeof verifyKnowledgeSchema>
) {
  const knowledgeRepo = new KnowledgeRepo(db)

  const knowledge = knowledgeRepo.getById(input.knowledge_id)
  if (!knowledge) {
    return {
      content: [{ type: 'text' as const, text: `Error: Knowledge ${input.knowledge_id} not found.` }],
    }
  }

  try {
    const result = await verifyKnowledgeEntry(llm, knowledge, db)

    return {
      content: [{
        type: 'text' as const,
        text: JSON.stringify({
          knowledge_id: input.knowledge_id,
          verification_status: result.status,
          verification_detail: result.detail,
        }),
      }],
    }
  } catch (e) {
    return {
      content: [{
        type: 'text' as const,
        text: `Verification failed: ${(e as Error).message}`,
      }],
    }
  }
}
