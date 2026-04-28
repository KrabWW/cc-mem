import { z } from 'zod'
import type { Database } from '../db/database.js'
import { RelationsRepo } from '../db/relations.js'
import { KnowledgeRepo } from '../db/knowledge.js'

export const addKnowledgeRelationSchema = z.object({
  source_id: z.string().describe('Source knowledge entry ID'),
  target_id: z.string().describe('Target knowledge entry ID'),
  relation_type: z.enum(['related_to', 'depends_on', 'contradicts', 'refines', 'extends']).describe('Type of relation'),
  strength: z.number().min(0).max(1).optional().describe('Relation strength (0-1, default 1.0)'),
})

export const queryRelationsSchema = z.object({
  knowledge_id: z.string().describe('Knowledge entry ID to query relations for'),
  direction: z.enum(['outgoing', 'incoming', 'both']).optional().default('both').describe('Direction of relations to return'),
  depth: z.number().min(1).max(5).optional().default(1).describe('Traversal depth (1-5)'),
  relation_type: z.string().optional().describe('Filter by relation type'),
})

export function addKnowledgeRelation(
  db: Database,
  input: z.infer<typeof addKnowledgeRelationSchema>
) {
  const knowledgeRepo = new KnowledgeRepo(db)

  const source = knowledgeRepo.getById(input.source_id)
  if (!source) {
    return {
      content: [{ type: 'text' as const, text: `Error: Source knowledge ${input.source_id} not found.` }],
    }
  }

  const target = knowledgeRepo.getById(input.target_id)
  if (!target) {
    return {
      content: [{ type: 'text' as const, text: `Error: Target knowledge ${input.target_id} not found.` }],
    }
  }

  const relationsRepo = new RelationsRepo(db)

  // Check for duplicate
  const existing = relationsRepo.getBySource(input.source_id)
  const duplicate = existing.find((r) => r.target_id === input.target_id && r.relation_type === input.relation_type)
  if (duplicate) {
    return {
      content: [{
        type: 'text' as const,
        text: `Relation already exists: ${input.source_id} --[${input.relation_type}]--> ${input.target_id} (id: ${duplicate.id})`,
      }],
    }
  }

  const relation = relationsRepo.create(input.source_id, input.target_id, input.relation_type, input.strength ?? 1.0)

  return {
    content: [{
      type: 'text' as const,
      text: [
        `Created relation: ${input.source_id} --[${input.relation_type}]--> ${input.target_id}`,
        `  id: ${relation.id}`,
        `  strength: ${relation.strength}`,
        `  source: ${source.entity} — ${source.summary}`,
        `  target: ${target.entity} — ${target.summary}`,
      ].join('\n'),
    }],
  }
}

export function queryRelations(
  db: Database,
  input: z.infer<typeof queryRelationsSchema>
) {
  const relationsRepo = new RelationsRepo(db)
  const knowledgeRepo = new KnowledgeRepo(db)

  const knowledge = knowledgeRepo.getById(input.knowledge_id)
  if (!knowledge) {
    return {
      content: [{ type: 'text' as const, text: `Error: Knowledge ${input.knowledge_id} not found.` }],
    }
  }

  const direction = input.direction ?? 'both'
  const depth = input.depth ?? 1

  let relations
  if (depth > 1 || direction === 'both') {
    relations = relationsRepo.getRelated(input.knowledge_id, depth)
    // Filter by direction after fetching
    if (direction === 'outgoing') {
      relations = relations.filter((r) => r.source_id === input.knowledge_id)
    } else if (direction === 'incoming') {
      relations = relations.filter((r) => r.target_id === input.knowledge_id)
    }
  } else if (direction === 'outgoing') {
    relations = relationsRepo.getBySource(input.knowledge_id)
  } else {
    relations = relationsRepo.getByTarget(input.knowledge_id)
  }

  // Filter by relation_type if specified
  if (input.relation_type) {
    relations = relations.filter((r) => r.relation_type === input.relation_type)
  }

  if (relations.length === 0) {
    return {
      content: [{
        type: 'text' as const,
        text: `No relations found for knowledge ${input.knowledge_id} (${direction}, depth=${depth})`,
      }],
    }
  }

  // Resolve related knowledge entries for display
  const resolvedIds = new Set<string>()
  const knowledgeMap = new Map<string, { entity: string; summary: string }>()
  knowledgeMap.set(input.knowledge_id, { entity: knowledge.entity, summary: knowledge.summary })

  for (const rel of relations) {
    for (const id of [rel.source_id, rel.target_id]) {
      if (!resolvedIds.has(id)) {
        resolvedIds.add(id)
        if (!knowledgeMap.has(id)) {
          const k = knowledgeRepo.getById(id)
          if (k) knowledgeMap.set(id, { entity: k.entity, summary: k.summary })
        }
      }
    }
  }

  const lines = [`Relations for ${input.knowledge_id} (${knowledge.entity}):`, '']
  for (const rel of relations) {
    const source = knowledgeMap.get(rel.source_id)
    const target = knowledgeMap.get(rel.target_id)
    const arrow = rel.relation_type === 'contradicts' ? '--[contradicts]-->' : `--[${rel.relation_type}]-->`
    lines.push(`  ${rel.source_id} ${arrow} ${rel.target_id}`)
    if (source) lines.push(`    from: ${source.entity} — ${source.summary}`)
    if (target) lines.push(`    to: ${target.entity} — ${target.summary}`)
    lines.push(`    strength: ${rel.strength}`)
    lines.push('')
  }

  lines.push(`Total: ${relations.length} relation(s)`)

  return {
    content: [{ type: 'text' as const, text: lines.join('\n') }],
  }
}
