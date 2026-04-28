import { z } from 'zod'
import type { Database } from '../db/database.js'
import type { LLMProvider } from '../llm/provider.js'
import {
  consolidateWorkingToObservation,
  consolidateObservationToKnowledge,
  activateKnowledgeToWorking,
} from '../pipeline/consolidation.js'

function getSessionId(): string {
  return process.env.CC_MEM_SESSION_ID || `consolidate-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
}

function getProject(): string {
  return process.env.CC_MEM_PROJECT || process.cwd().split('/').pop() || 'default'
}

export const consolidateMemorySchema = z.object({
  action: z.enum(['promote_working', 'promote_observation', 'activate_knowledge']).describe(
    'Consolidation action: promote_working (working memory → observation), promote_observation (observation → knowledge), activate_knowledge (knowledge → working memory)'
  ),
  observation_id: z.string().optional().describe('Observation ID for promote_observation action'),
  query: z.string().optional().describe('Search query for activate_knowledge action'),
  project: z.string().optional().describe('Project scope for activate_knowledge'),
  importance_threshold: z.number().min(0).max(1).optional().describe('Minimum importance for promote_working (default 0.7)'),
})

export async function consolidateMemory(
  db: Database,
  llm: LLMProvider,
  input: z.infer<typeof consolidateMemorySchema>
) {
  const { action } = input

  if (action === 'promote_working') {
    const sessionId = getSessionId()
    const result = consolidateWorkingToObservation(
      db, sessionId, input.importance_threshold ?? 0.7
    )
    return {
      content: [{
        type: 'text' as const,
        text: JSON.stringify({
          action: 'promote_working',
          promoted: result.promoted,
          observation_ids: result.ids,
          errors: result.errors,
        }),
      }],
    }
  }

  if (action === 'promote_observation') {
    if (!input.observation_id) {
      return {
        content: [{ type: 'text' as const, text: 'Error: observation_id is required for promote_observation action.' }],
      }
    }

    const result = await consolidateObservationToKnowledge(db, llm, input.observation_id)

    if (!result.eligible) {
      return {
        content: [{ type: 'text' as const, text: `Not eligible: ${result.reason}` }],
      }
    }

    const pipelineResult = result.result
    return {
      content: [{
        type: 'text' as const,
        text: JSON.stringify({
          action: 'promote_observation',
          pipeline_action: pipelineResult!.action,
          knowledge_id: pipelineResult!.knowledgeId,
          reason: pipelineResult!.reason,
          phases: pipelineResult!.phases.map((p) => `${p.name}:${p.status}`).join(', '),
        }),
      }],
    }
  }

  if (action === 'activate_knowledge') {
    if (!input.query) {
      return {
        content: [{ type: 'text' as const, text: 'Error: query is required for activate_knowledge action.' }],
      }
    }

    const sessionId = getSessionId()
    const project = input.project || getProject()
    const result = activateKnowledgeToWorking(db, project, sessionId, input.query)

    return {
      content: [{
        type: 'text' as const,
        text: JSON.stringify({
          action: 'activate_knowledge',
          activated: result.promoted,
          working_memory_ids: result.ids,
          errors: result.errors,
        }),
      }],
    }
  }

  return {
    content: [{ type: 'text' as const, text: `Error: Unknown action ${action}` }],
  }
}
