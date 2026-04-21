import http from 'node:http'
import type { Database } from '../../db/database.js'
import { ObservationsRepo } from '../../db/observations.js'
import { KnowledgeRepo } from '../../db/knowledge.js'
import { jsonResponse } from '../server.js'

export async function handleProjects(req: http.IncomingMessage, res: http.ServerResponse, db: Database) {
  if (req.method !== 'GET') {
    return jsonResponse(res, { error: 'Method not allowed' }, 405)
  }

  const obsRepo = new ObservationsRepo(db)
  const knowledgeRepo = new KnowledgeRepo(db)

  const obsProjects = obsRepo.listProjects()

  // Get knowledge counts per project
  const knowledgeResult = db.getDb().exec(
    'SELECT project, COUNT(*) as count FROM knowledge GROUP BY project'
  )
  const knowledgeCounts: Record<string, number> = {}
  if (knowledgeResult[0]) {
    knowledgeResult[0].values.forEach((row: unknown[]) => {
      knowledgeCounts[row[0] as string] = row[1] as number
    })
  }

  const projects = obsProjects.map((p) => ({
    project: p.project,
    observation_count: p.count,
    knowledge_count: knowledgeCounts[p.project] || 0,
    last_activity: p.last_activity,
  }))

  jsonResponse(res, { projects })
}
