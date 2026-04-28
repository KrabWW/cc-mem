import { z } from 'zod'
import type { Database } from '../db/database.js'
import { ObservationsRepo } from '../db/observations.js'
import { KnowledgeRepo } from '../db/knowledge.js'
import { SessionsRepo } from '../db/sessions.js'
import { SearchRepo } from '../db/search.js'
import { gsscPipeline, DEFAULT_GSSC_OPTIONS } from '../pipeline/gssc.js'
import { detectProject } from '../utils/project.js'

export const getContextSchema = z.object({
  project: z.string().optional(),
  limit: z.number().optional(),
  relevance_weight: z.number().min(0).max(1).default(0.7).optional(),
  recency_weight: z.number().min(0).max(1).default(0.3).optional(),
  max_chars: z.number().min(500).default(4000).optional(),
  exploration_temperature: z.number().min(0).max(1).optional().default(0.1),
})

export function getContext(
  db: Database,
  input: z.infer<typeof getContextSchema>,
  cwd: string
) {
  const project = detectProject(cwd, input.project)
  const obs = new ObservationsRepo(db)
  const knowledgeRepo = new KnowledgeRepo(db)
  const sessions = new SessionsRepo(db)

  let observations = obs.listByProject(project, input.limit || 20)
  const knowledge = knowledgeRepo.listByProject(project, { status: 'active' })
  const lastSession = sessions.getLatestByProject(project)

  // Apply exploration/exploitation balance
  const searchRepo = new SearchRepo(db)
  observations = searchRepo.applyExploration(observations as import('../db/search.js').SearchResult[], input.exploration_temperature ?? 0.1)

  // Increment access for returned observations (non-blocking)
  for (const observation of observations) {
    obs.incrementAccess(observation.id)
  }
  for (const k of knowledge) {
    knowledgeRepo.incrementAccess(k.id)
  }

  const gsscContext = gsscPipeline(observations, knowledge, lastSession, {
    relevance_weight: input.relevance_weight ?? DEFAULT_GSSC_OPTIONS.relevance_weight,
    recency_weight: input.recency_weight ?? DEFAULT_GSSC_OPTIONS.recency_weight,
    max_chars: input.max_chars ?? DEFAULT_GSSC_OPTIONS.max_chars,
  })

  return {
    content: [
      {
        type: 'text' as const,
        text: JSON.stringify({
          observations: observations.map((o) => ({
            id: o.id,
            type: o.type,
            title: o.title,
            narrative: o.narrative,
            created_at: o.created_at,
          })),
          last_summary: lastSession?.summary
            ? JSON.parse(lastSession.summary)
            : null,
          formatted_context: gsscContext,
        }),
      },
    ],
  }
}
