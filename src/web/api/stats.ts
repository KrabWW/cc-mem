import http from 'node:http'
import type { Database } from '../../db/database.js'
import { jsonResponse } from '../server.js'

export async function handleStats(req: http.IncomingMessage, res: http.ServerResponse, db: Database) {
  if (req.method !== 'GET') {
    return jsonResponse(res, { error: 'Method not allowed' }, 405)
  }

  const database = db.getDb()

  // Total observations
  const obsTotalResult = database.exec('SELECT COUNT(*) as count FROM observations')
  const totalObservations = obsTotalResult[0]?.values[0]?.[0] as number || 0

  // Total knowledge
  const knowledgeTotalResult = database.exec('SELECT COUNT(*) as count FROM knowledge')
  const totalKnowledge = knowledgeTotalResult[0]?.values[0]?.[0] as number || 0

  // Verification rates
  const verifiedResult = database.exec(
    "SELECT COUNT(*) as count FROM knowledge WHERE verification_status = 'verified'"
  )
  const verifiedCount = verifiedResult[0]?.values[0]?.[0] as number || 0

  const needsReviewResult = database.exec(
    "SELECT COUNT(*) as count FROM knowledge WHERE verification_status = 'needs_review'"
  )
  const needsReviewCount = needsReviewResult[0]?.values[0]?.[0] as number || 0

  const verificationRate = totalKnowledge > 0 ? (verifiedCount / totalKnowledge) * 100 : 0

  // Score distributions
  const obsScoreRanges = database.exec(`
    SELECT
      CASE
        WHEN utility_score >= 8 THEN '8-10'
        WHEN utility_score >= 5 THEN '5-7'
        ELSE '1-4'
      END as range,
      COUNT(*) as count
    FROM observations
    GROUP BY range
  `)

  const obsScoreDistribution: Record<string, number> = { '1-4': 0, '5-7': 0, '8-10': 0 }
  if (obsScoreRanges[0]) {
    obsScoreRanges[0].values.forEach((row: unknown[]) => {
      obsScoreDistribution[row[0] as string] = row[1] as number
    })
  }

  const knowledgeScoreRanges = database.exec(`
    SELECT
      CASE
        WHEN utility_score >= 8 THEN '8-10'
        WHEN utility_score >= 5 THEN '5-7'
        ELSE '1-4'
      END as range,
      COUNT(*) as count
    FROM knowledge
    GROUP BY range
  `)

  const knowledgeScoreDistribution: Record<string, number> = { '1-4': 0, '5-7': 0, '8-10': 0 }
  if (knowledgeScoreRanges[0]) {
    knowledgeScoreRanges[0].values.forEach((row: unknown[]) => {
      knowledgeScoreDistribution[row[0] as string] = row[1] as number
    })
  }

  // Pending review counts
  const obsPendingResult = database.exec(
    "SELECT COUNT(*) as count FROM observations WHERE status = 'needs_review'"
  )
  const obsPendingCount = obsPendingResult[0]?.values[0]?.[0] as number || 0

  const knowledgeUnverifiedResult = database.exec(
    "SELECT COUNT(*) as count FROM knowledge WHERE verification_status = 'unverified'"
  )
  const knowledgeUnverifiedCount = knowledgeUnverifiedResult[0]?.values[0]?.[0] as number || 0

  jsonResponse(res, {
    total_observations: totalObservations,
    total_knowledge: totalKnowledge,
    verified_count: verifiedCount,
    verification_rate: Math.round(verificationRate * 10) / 10,
    needs_review_count: needsReviewCount,
    obs_pending_review: obsPendingCount,
    knowledge_unverified: knowledgeUnverifiedCount,
    obs_score_distribution: obsScoreDistribution,
    knowledge_score_distribution: knowledgeScoreDistribution,
  })
}
