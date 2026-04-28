import type { LLMProvider } from '../llm/provider.js'

/**
 * Generate a hypothetical document that would be a perfect answer to the query.
 * This document is then embedded and used for vector search (HyDE technique).
 */
export async function generateHypotheticalDocument(
  llm: LLMProvider,
  query: string
): Promise<string> {
  const prompt = `Generate a detailed, factual document that would be a perfect answer to this query: ${query}. Be specific and thorough.`
  // Use scoreUtility as a lightweight text-generation proxy — it accepts free text.
  // We actually need a generate call, so use embed's error message trick or
  // leverage the LLM directly. Since LLMProvider doesn't have a generate method,
  // we extract observation as a workaround that returns structured text.
  // For HyDE we need raw text generation — use extractKnowledge with a minimal input.
  const result = await llm.extractKnowledge(
    { title: prompt, narrative: null, facts: null, concepts: null },
    []
  )

  if (result.action === 'create') {
    return `${result.summary}${result.detail ? ' ' + result.detail : ''}`
  }

  // Fallback: return the original query
  return query
}

/**
 * Expand a query into multiple variant queries using LLM.
 * Returns the original query as fallback if expansion fails.
 */
export async function expandQuery(
  llm: LLMProvider,
  query: string
): Promise<string[]> {
  const prompt = `Generate 3 different search queries that would find relevant information for: ${query}. Return as JSON array.`

  try {
    const result = await llm.extractKnowledge(
      { title: prompt, narrative: null, facts: null, concepts: null },
      []
    )

    if (result.action === 'create') {
      // Try to parse the summary as a JSON array
      const text = result.summary.trim()
      const jsonMatch = text.match(/\[[\s\S]*\]/)
      if (jsonMatch) {
        const parsed = JSON.parse(jsonMatch[0]) as unknown
        if (Array.isArray(parsed) && parsed.length > 0 && parsed.every((q) => typeof q === 'string')) {
          return parsed as string[]
        }
      }
    }

    return [query]
  } catch {
    return [query]
  }
}
