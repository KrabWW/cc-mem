import { z } from 'zod'
import type { Database } from '../db/database.js'
import type { LLMProvider } from '../llm/provider.js'
import { SearchRepo } from '../db/search.js'
import { ObservationsRepo } from '../db/observations.js'
import { EmbeddingEngine } from '../embeddings/engine.js'
import { generateHypotheticalDocument, expandQuery } from '../pipeline/hyde.js'

export const searchSchema = z.object({
  query: z.string(),
  limit: z.number().optional(),
  type: z.string().optional(),
  project: z.string().optional(),
  status: z.string().optional(),
  since: z.string().optional(),
  use_hyde: z.boolean().optional().default(false),
  use_expansion: z.boolean().optional().default(false),
  exploration_temperature: z.number().min(0).max(1).optional().default(0.1),
})

export async function search(db: Database, llm: LLMProvider, input: z.infer<typeof searchSchema>) {
  const repo = new SearchRepo(db)
  const embeddingEngine = new EmbeddingEngine(llm)
  const searchOptions = {
    limit: input.limit,
    type: input.type,
    project: input.project,
    status: input.status,
    since: input.since,
  }

  let queries: string[] = [input.query]
  let searchEmbedding: number[] | null = null

  // Query expansion: generate multiple query variants
  if (input.use_expansion) {
    queries = await expandQuery(llm, input.query)
  }

  // HyDE: generate hypothetical document and embed it
  if (input.use_hyde) {
    if (input.use_expansion) {
      // Generate HyDE for each expanded query, combine them
      const allHydeDocs: string[] = []
      for (const q of queries) {
        const hydeDoc = await generateHypotheticalDocument(llm, q)
        allHydeDocs.push(hydeDoc)
      }
      // Embed the combined hypothetical documents
      const combinedDoc = allHydeDocs.join(' ')
      searchEmbedding = (await embeddingEngine.embed(combinedDoc)).vector
    } else {
      const hydeDoc = await generateHypotheticalDocument(llm, input.query)
      searchEmbedding = (await embeddingEngine.embed(hydeDoc)).vector
    }
  } else {
    // Use standard query embedding
    searchEmbedding = (await embeddingEngine.embed(input.query)).vector
  }

  let results
  if (input.use_expansion && queries.length > 1) {
    results = repo.multiQuerySearch(queries, searchEmbedding, searchOptions)
  } else {
    results = repo.hybridSearch(input.query, searchEmbedding, searchOptions)
  }

  // Apply exploration/exploitation balance
  results = repo.applyExploration(results, input.exploration_temperature ?? 0.1)

  // Increment access for returned items (non-blocking)
  if (results.length > 0) {
    const obs = new ObservationsRepo(db)
    for (const result of results) {
      obs.incrementAccess(result.id)
    }
  }
  return {
    content: [
      { type: 'text' as const, text: JSON.stringify({ results }) },
    ],
  }
}
