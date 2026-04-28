import { v7 as uuidv7 } from 'uuid'
import type { Database } from './database.js'

export interface WorkingMemoryEntry {
  id: string
  session_id: string
  content: string
  importance: number
  created_at: string
  expires_at: string
}

export class WorkingMemoryRepo {
  private db: Database

  constructor(db: Database) {
    this.db = db
  }

  create(sessionId: string, content: string, ttlMinutes = 60, importance = 0.5): WorkingMemoryEntry {
    const id = uuidv7()
    const now = new Date()
    const expiresAt = new Date(now.getTime() + ttlMinutes * 60_000)

    this.db.getDb().run(
      'INSERT INTO working_memory (id, session_id, content, importance, created_at, expires_at) VALUES (?, ?, ?, ?, ?, ?)',
      [id, sessionId, content, importance, now.toISOString(), expiresAt.toISOString()]
    )
    this.db.persist()

    return { id, session_id: sessionId, content, importance, created_at: now.toISOString(), expires_at: expiresAt.toISOString() }
  }

  getBySession(sessionId: string): WorkingMemoryEntry[] {
    const now = new Date().toISOString()
    const result = this.db.getDb().exec(
      'SELECT * FROM working_memory WHERE session_id = ? AND expires_at > ? ORDER BY importance DESC',
      [sessionId, now]
    )
    if (!result[0]) return []
    return result[0].values.map((row) => ({
      id: row[0] as string,
      session_id: row[1] as string,
      content: row[2] as string,
      importance: row[3] as number,
      created_at: row[4] as string,
      expires_at: row[5] as string,
    }))
  }

  cleanup(): number {
    const now = new Date().toISOString()
    const result = this.db.getDb().exec(
      'SELECT COUNT(*) FROM working_memory WHERE expires_at <= ?',
      [now]
    )
    const count = (result[0]?.values[0]?.[0] as number) ?? 0
    this.db.getDb().run('DELETE FROM working_memory WHERE expires_at <= ?', [now])
    this.db.persist()
    return count
  }

  count(sessionId: string): number {
    const now = new Date().toISOString()
    const result = this.db.getDb().exec(
      'SELECT COUNT(*) FROM working_memory WHERE session_id = ? AND expires_at > ?',
      [sessionId, now]
    )
    return (result[0]?.values[0]?.[0] as number) ?? 0
  }

  delete(id: string): boolean {
    this.db.getDb().run('DELETE FROM working_memory WHERE id = ?', [id])
    const changes = this.db.getDb().getRowsModified()
    this.db.persist()
    return changes > 0
  }
}
