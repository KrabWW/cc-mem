import { describe, it, expect, vi, beforeEach } from 'vitest'
import { verifyKnowledgeEntry } from '../../src/verification/verifier.js'
import type { LLMProvider, Knowledge, VerificationResult } from '../../src/llm/provider.js'
import type { Database } from '../../src/db/database.js'

function createMockDb(): any {
  const observations = new Map<string, any>()
  const knowledge = new Map<string, any>()
  const embeddings = new Map<string, any>()

  return {
    getDb: () => ({
      exec: vi.fn((sql: string, params?: any[]) => {
        const s = sql.toLowerCase()
        if (s.includes('from knowledge where id')) {
          const id = params?.[0] as string
          const k = knowledge.get(id)
          if (!k) return []
          return [{ columns: Object.keys(k), values: [Object.values(k)] }]
        }
        if (s.includes('from observations where id')) {
          const id = params?.[0] as string
          const o = observations.get(id)
          if (!o) return []
          return [{ columns: Object.keys(o), values: [Object.values(o)] }]
        }
        if (s.includes('from knowledge where project')) {
          const project = params?.[0] as string
          const items = [...knowledge.values()].filter(k => k.project === project)
          if (items.length === 0) return []
          return [{ columns: Object.keys(items[0]), values: items.map(i => Object.values(i)) }]
        }
        return []
      }),
      run: vi.fn((sql: string, params?: any[]) => {
        const s = sql.toLowerCase()
        if (s.includes('insert into knowledge')) {
          const id = params?.[0] as string
          knowledge.set(id, {
            id, kind: params?.[1], entity: params?.[2], summary: params?.[3],
            detail: params?.[4], source_observation_id: params?.[5],
            status: 'active', project: params?.[6], created_at: params?.[7],
            utility_score: 5, access_count: 0, last_accessed_at: null,
            score_updated_at: null, verification_status: 'unverified', verification_detail: null,
          })
        }
        if (s.includes('update knowledge set verification_status')) {
          // verification update
        }
        if (s.includes('update knowledge set status')) {
          // status update
        }
      }),
    }),
    persist: vi.fn(),
    _observations: observations,
    _knowledge: knowledge,
  }
}

function createMockKnowledge(overrides: Partial<Knowledge> = {}): Knowledge {
  return {
    id: 'k1',
    kind: 'rule',
    entity: 'auth',
    summary: 'Use JWT for authentication',
    detail: 'All API endpoints require JWT bearer tokens',
    source_observation_id: 'obs1',
    status: 'active',
    project: 'test-project',
    created_at: new Date().toISOString(),
    utility_score: 7,
    access_count: 0,
    last_accessed_at: null,
    score_updated_at: null,
    verification_status: 'unverified',
    verification_detail: null,
    ...overrides,
  }
}

function createMockObservation() {
  return {
    id: 'obs1', session_id: 's1', type: 'discovery',
    title: 'Auth decision', narrative: 'Decided to use JWT',
    facts: '["JWT"]', concepts: '["auth"]',
    files_read: null, files_modified: null,
    project: 'test-project', content_hash: null,
    prompt_number: null, status: 'confirmed',
    reviewed_at: null, created_at: new Date().toISOString(),
    discovery_tokens: 0, utility_score: 7, access_count: 0,
    last_accessed_at: null, score_updated_at: null,
  }
}

describe('verifyKnowledgeEntry', () => {
  let mockDb: any
  let mockLlm: LLMProvider

  beforeEach(() => {
    mockDb = createMockDb()
    // Pre-populate the source observation
    mockDb._observations.set('obs1', createMockObservation())
  })

  it('returns needs_review when no source observation id', async () => {
    const knowledge = createMockKnowledge({ source_observation_id: null })
    const result = await verifyKnowledgeEntry(mockLlm, knowledge, mockDb)
    expect(result.status).toBe('needs_review')
  })

  it('returns needs_review when source observation not found', async () => {
    const knowledge = createMockKnowledge({ source_observation_id: 'nonexistent' })
    const result = await verifyKnowledgeEntry(mockLlm, knowledge, mockDb)
    expect(result.status).toBe('needs_review')
  })

  it('returns verified when LLM verification passes', async () => {
    const knowledge = createMockKnowledge()
    mockLlm = {
      verifyKnowledge: vi.fn().mockResolvedValue({
        passed: true,
        checks: { factual_accuracy: true, no_hallucination: true, completeness: true },
        notes: 'All checks passed',
      }),
    } as unknown as LLMProvider

    const result = await verifyKnowledgeEntry(mockLlm, knowledge, mockDb)
    expect(result.status).toBe('verified')
  })

  it('returns needs_review when LLM verification fails', async () => {
    const knowledge = createMockKnowledge()
    mockLlm = {
      verifyKnowledge: vi.fn().mockResolvedValue({
        passed: false,
        checks: { factual_accuracy: false, no_hallucination: false, completeness: true },
        notes: 'Contains hallucinated details',
      }),
    } as unknown as LLMProvider

    const result = await verifyKnowledgeEntry(mockLlm, knowledge, mockDb)
    expect(result.status).toBe('needs_review')
  })
})
