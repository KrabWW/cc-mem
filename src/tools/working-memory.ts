import { z } from 'zod'
import type { Database } from '../db/database.js'
import { WorkingMemoryRepo } from '../db/working-memory.js'

function getSessionId(): string {
  return process.env.CC_MEM_SESSION_ID || `wm-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
}

export const addWorkingMemorySchema = z.object({
  content: z.string().describe('Content to store in working memory'),
  ttl_minutes: z.number().optional().describe('Time-to-live in minutes (default 60)'),
  importance: z.number().min(0).max(1).optional().describe('Importance score 0-1 (default 0.5)'),
})

export function addWorkingMemory(db: Database, input: z.infer<typeof addWorkingMemorySchema>) {
  const repo = new WorkingMemoryRepo(db)
  const sessionId = getSessionId()
  const entry = repo.create(sessionId, input.content, input.ttl_minutes ?? 60, input.importance ?? 0.5)

  return {
    content: [
      { type: 'text' as const, text: JSON.stringify({ id: entry.id, session_id: entry.session_id, expires_at: entry.expires_at }) },
    ],
  }
}

export const getWorkingMemorySchema = z.object({
  limit: z.number().optional().describe('Max items to return (default 20)'),
})

export function getWorkingMemory(db: Database, input: z.infer<typeof getWorkingMemorySchema>) {
  const repo = new WorkingMemoryRepo(db)
  const sessionId = getSessionId()
  const entries = repo.getBySession(sessionId)
  const limit = input.limit ?? 20

  return {
    content: [
      { type: 'text' as const, text: JSON.stringify({ session_id: sessionId, count: entries.length, entries: entries.slice(0, limit) }) },
    ],
  }
}
