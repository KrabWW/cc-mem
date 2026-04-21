import type { LLMProvider } from '../llm/provider.js'
import type { Knowledge } from '../llm/provider.js'
import { KnowledgeRepo } from '../db/knowledge.js'

export interface MergerInput {
  kind: string
  entity: string
  summary: string
  detail?: string
  existingId: string
}

export interface MergerResult {
  action: 'merge' | 'keep_separate'
  mergedKnowledge?: {
    kind: string
    entity: string
    summary: string
    detail?: string
  }
  reason: string
}

const MERGE_SYSTEM_PROMPT = `你是一个知识合并决策器。判断两条知识是否应该合并。

规则：
1. 如果两者表达的是同一知识点，只是表述不同 → 合并 (merge)
2. 如果两者是相关但独立的知识点 → 保留 (keep_separate)

已有知识：
kind: {existing_kind}
entity: {existing_entity}
summary: {existing_summary}
detail: {existing_detail}

新知识：
kind: {new_kind}
entity: {new_entity}
summary: {new_summary}
detail: {new_detail}

严格输出 JSON：
{"action": "merge" | "keep_separate", "reason": "..."}

如果 action 是 "merge"，可以在 reason 中说明如何合并。`

/**
 * Phase 6: For near-duplicates, use LLM to decide merge or keep separate
 */
export async function decideMerge(
  llm: LLMProvider,
  db: any,
  input: MergerInput
): Promise<MergerResult> {
  const knowledgeRepo = new KnowledgeRepo(db)
  const existing = knowledgeRepo.getById(input.existingId)

  if (!existing) {
    return {
      action: 'keep_separate',
      reason: 'Existing knowledge not found',
    }
  }

  // Build prompt
  const prompt = MERGE_SYSTEM_PROMPT
    .replace('{existing_kind}', existing.kind)
    .replace('{existing_entity}', existing.entity)
    .replace('{existing_summary}', existing.summary)
    .replace('{existing_detail}', existing.detail || '')
    .replace('{new_kind}', input.kind)
    .replace('{new_entity}', input.entity)
    .replace('{new_summary}', input.summary)
    .replace('{new_detail}', input.detail || '')

  try {
    // Call LLM using a simple fetch
    const result = await llm.extractKnowledge(
      {
        title: `Merge decision: ${input.summary}`,
        narrative: prompt,
        project: '',
      },
      [existing]
    )

    // Parse the LLM response
    if (result.action === 'skip') {
      return {
        action: 'keep_separate',
        reason: result.reason || 'LLM skipped merge decision',
      }
    }

    if (result.action === 'create') {
      return {
        action: 'merge',
        mergedKnowledge: {
          kind: result.kind,
          entity: result.entity,
          summary: result.summary,
          detail: result.detail,
        },
        reason: 'LLM decided to merge knowledge',
      }
    }

    // action === 'duplicate'
    return {
      action: 'keep_separate',
      reason: 'Existing duplicate found',
    }
  } catch {
    // On error, default to keeping separate
    return {
      action: 'keep_separate',
      reason: 'Merge decision failed, defaulting to keep separate',
    }
  }
}
