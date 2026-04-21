import { describe, it, expect, vi } from 'vitest'
import { EmbeddingEngine } from '../../src/embeddings/engine.js'
import type { LLMProvider } from '../../src/llm/provider.js'

describe('EmbeddingEngine', () => {
  const testVector = new Array(256).fill(0).map((_, i) => i / 256)

  it('returns API vector when embed succeeds', async () => {
    const mockLlm = { embed: vi.fn().mockResolvedValue(testVector) } as unknown as LLMProvider
    const engine = new EmbeddingEngine(mockLlm, true)
    const result = await engine.embed('test text')
    expect(result.vector).toEqual(testVector)
    expect(result.model).toBe('api')
  })

  it('falls back to local when API fails and fallback enabled', async () => {
    const mockLlm = { embed: vi.fn().mockRejectedValue(new Error('API error')) } as unknown as LLMProvider
    const engine = new EmbeddingEngine(mockLlm, true)
    const result = await engine.embed('test text')
    expect(result.vector.length).toBe(256)
    expect(result.model).toBe('local-bow-256')
  })

  it('throws when API fails and fallback disabled', async () => {
    const mockLlm = { embed: vi.fn().mockRejectedValue(new Error('API error')) } as unknown as LLMProvider
    const engine = new EmbeddingEngine(mockLlm, false)
    await expect(engine.embed('test text')).rejects.toThrow('Embedding generation failed')
  })
})
