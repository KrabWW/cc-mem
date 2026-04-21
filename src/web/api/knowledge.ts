import http from 'node:http'
import type { Database } from '../../db/database.js'
import type { LLMProvider } from '../../llm/provider.js'
import type { Knowledge } from '../../llm/provider.js'
import { KnowledgeRepo } from '../../db/knowledge.js'
import { verifyKnowledgeEntry } from '../../verification/verifier.js'
import { jsonResponse, parseBody } from '../server.js'

export async function handleKnowledge(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  url: URL,
  db: Database,
  llm: LLMProvider
) {
  const repo = new KnowledgeRepo(db)
  const path = url.pathname.slice(8) // Remove '/api/v1/'

  // GET /api/v1/knowledge?project=&verification_status=
  if (req.method === 'GET' && path === 'knowledge') {
    const project = url.searchParams.get('project') || ''
    const verificationStatus = url.searchParams.get('verification_status') || ''

    let sql = 'SELECT * FROM knowledge'
    const params: (string | number)[] = []

    if (project) {
      sql += ' WHERE project = ?'
      params.push(project)
    }
    if (verificationStatus) {
      sql += project ? ' AND verification_status = ?' : ' WHERE verification_status = ?'
      params.push(verificationStatus)
    }

    sql += ' ORDER BY created_at DESC LIMIT 100'

    const result = db.getDb().exec(sql, params.length ? params : undefined)
    const knowledge = result[0]
      ? result[0].values.map((row: unknown[]) => mapRow(result[0].columns, row))
      : []

    return jsonResponse(res, { knowledge })
  }

  // GET /api/v1/knowledge/:id
  if (req.method === 'GET' && path.startsWith('knowledge/')) {
    const id = path.slice(10) // Remove 'knowledge/'
    const entry = repo.getById(id)

    if (!entry) {
      return jsonResponse(res, { error: 'Not found' }, 404)
    }

    return jsonResponse(res, { knowledge: entry })
  }

  // PUT /api/v1/knowledge/:id
  if (req.method === 'PUT' && path.startsWith('knowledge/') && !path.includes('/verify') && !path.includes('/review')) {
    const id = path.slice(10)
    const body = (await parseBody(req)) as {
      kind?: string
      entity?: string
      summary?: string
      detail?: string
    }

    repo.updateFields(id, body)

    // Reset verification status after edit
    repo.updateVerification(id, 'unverified', null)

    const updated = repo.getById(id)

    if (!updated) {
      return jsonResponse(res, { error: 'Not found' }, 404)
    }

    return jsonResponse(res, { knowledge: updated })
  }

  // POST /api/v1/knowledge/:id/verify
  if (req.method === 'POST' && path.includes('/verify')) {
    const id = path.slice(10, path.indexOf('/verify'))
    const entry = repo.getById(id)

    if (!entry) {
      return jsonResponse(res, { error: 'Not found' }, 404)
    }

    // Trigger re-verification
    const result = await verifyKnowledgeEntry(llm, entry as Knowledge, db)

    const updated = repo.getById(id)
    return jsonResponse(res, { knowledge: updated, verification: result })
  }

  // POST /api/v1/knowledge/:id/review
  if (req.method === 'POST' && path.includes('/review')) {
    const id = path.slice(10, path.indexOf('/review'))
    const body = (await parseBody(req)) as { action: 'confirm' | 'reject' | 'deprecate' }

    if (body.action === 'deprecate') {
      repo.updateStatus(id, 'deprecated')
    } else if (body.action === 'confirm') {
      repo.updateStatus(id, 'active')
    } else if (body.action === 'reject') {
      // Reject is not a valid status for knowledge, use deprecated instead
      repo.updateStatus(id, 'deprecated')
    }

    const updated = repo.getById(id)
    return jsonResponse(res, { knowledge: updated })
  }

  jsonResponse(res, { error: 'Not found' }, 404)
}

function mapRow(columns: string[], values: unknown[]) {
  const obj: Record<string, unknown> = {}
  columns.forEach((col, i) => {
    obj[col] = values[i]
  })
  return obj
}
