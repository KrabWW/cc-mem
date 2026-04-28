import { z } from 'zod'
import type { Database } from '../db/database.js'

export const assessPipelineQualitySchema = z.object({
  observation_id: z.string().optional(),
  project: z.string().optional(),
  limit: z.number().optional().default(50),
})

interface PhaseStat {
  count: number
  totalQuality: number
  qualityScores: number[]
}

export function assessPipelineQuality(
  db: Database,
  input: z.infer<typeof assessPipelineQualitySchema>
) {
  const limit = input.limit ?? 50

  let rows: Array<{
    phase: string
    status: string
    quality_score: number | null
    quality_detail: string | null
    observation_id: string
    created_at: string
  }>

  if (input.observation_id) {
    const result = db.getDb().exec(
      'SELECT phase, status, quality_score, quality_detail, observation_id, created_at FROM pipeline_log WHERE observation_id = ? ORDER BY created_at DESC',
      [input.observation_id]
    )
    rows = result[0] ? result[0].values.map(r => ({
      phase: r[0] as string,
      status: r[1] as string,
      quality_score: r[2] as number | null,
      quality_detail: r[3] as string | null,
      observation_id: r[4] as string,
      created_at: r[5] as string,
    })) : []
  } else if (input.project) {
    const result = db.getDb().exec(
      `SELECT p.phase, p.status, p.quality_score, p.quality_detail, p.observation_id, p.created_at
       FROM pipeline_log p
       JOIN observations o ON p.observation_id = o.id
       WHERE o.project = ?
       ORDER BY p.created_at DESC
       LIMIT ?`,
      [input.project, limit]
    )
    rows = result[0] ? result[0].values.map(r => ({
      phase: r[0] as string,
      status: r[1] as string,
      quality_score: r[2] as number | null,
      quality_detail: r[3] as string | null,
      observation_id: r[4] as string,
      created_at: r[5] as string,
    })) : []
  } else {
    const result = db.getDb().exec(
      'SELECT phase, status, quality_score, quality_detail, observation_id, created_at FROM pipeline_log ORDER BY created_at DESC LIMIT ?',
      [limit]
    )
    rows = result[0] ? result[0].values.map(r => ({
      phase: r[0] as string,
      status: r[1] as string,
      quality_score: r[2] as number | null,
      quality_detail: r[3] as string | null,
      observation_id: r[4] as string,
      created_at: r[5] as string,
    })) : []
  }

  if (rows.length === 0) {
    return {
      content: [{ type: 'text' as const, text: 'No pipeline log entries found.' }],
    }
  }

  // Compute per-phase statistics
  const stats: Record<string, PhaseStat> = {}
  for (const row of rows) {
    if (!stats[row.phase]) {
      stats[row.phase] = { count: 0, totalQuality: 0, qualityScores: [] }
    }
    stats[row.phase].count++
    if (row.quality_score != null) {
      stats[row.phase].totalQuality += row.quality_score
      stats[row.phase].qualityScores.push(row.quality_score)
    }
  }

  // Build report
  const lines: string[] = ['Pipeline Quality Report', '='.repeat(40)]

  if (input.observation_id) {
    lines.push(`Observation: ${input.observation_id}`)
  } else if (input.project) {
    lines.push(`Project: ${input.project}`)
  }
  lines.push(`Entries analyzed: ${rows.length}`)
  lines.push('')

  // Per-phase summary
  const weakPhases: string[] = []
  for (const [phase, stat] of Object.entries(stats)) {
    const avg = stat.qualityScores.length > 0
      ? stat.totalQuality / stat.qualityScores.length
      : null
    const qualityStr = avg != null ? avg.toFixed(2) : 'N/A'
    const status = `${phase}: avg_quality=${qualityStr}, entries=${stat.count}, with_quality_data=${stat.qualityScores.length}`
    lines.push(`  ${status}`)

    if (avg != null && avg < 0.7) {
      weakPhases.push(phase)
    }
  }

  // Weak phases
  if (weakPhases.length > 0) {
    lines.push('')
    lines.push('Weak Phases (quality < 0.7):')
    for (const phase of weakPhases) {
      const stat = stats[phase]
      const avg = stat.totalQuality / stat.qualityScores.length
      lines.push(`  [!] ${phase}: ${avg.toFixed(2)}`)
    }
  } else {
    lines.push('')
    lines.push('All phases healthy (no phases below 0.7 threshold).')
  }

  // Overall pipeline health
  const allScores: number[] = []
  for (const stat of Object.values(stats)) {
    allScores.push(...stat.qualityScores)
  }
  const overallAvg = allScores.length > 0
    ? allScores.reduce((a, b) => a + b, 0) / allScores.length
    : 0
  lines.push('')
  lines.push(`Overall pipeline health: ${overallAvg.toFixed(2)}`)

  return {
    content: [{ type: 'text' as const, text: lines.join('\n') }],
  }
}
