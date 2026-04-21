import http from 'node:http'
import type { Database } from '../../db/database.js'
import type { LLMProvider } from '../../llm/provider.js'
import { ObservationsRepo } from '../../db/observations.js'
import { jsonResponse, parseBody } from '../server.js'

export async function handleObservations(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  url: URL,
  db: Database,
  _llm: LLMProvider
) {
  const repo = new ObservationsRepo(db)
  const path = url.pathname.slice(8) // Remove '/api/v1/'

  // GET /api/v1/observations?project=&status=
  if (req.method === 'GET' && path === 'observations') {
    const project = url.searchParams.get('project') || ''
    const status = url.searchParams.get('status') || ''

    let sql = 'SELECT * FROM observations'
    const params: (string | number)[] = []

    if (project) {
      sql += ' WHERE project = ?'
      params.push(project)
    }
    if (status) {
      sql += project ? ' AND status = ?' : ' WHERE status = ?'
      params.push(status)
    }

    sql += ' ORDER BY created_at DESC LIMIT 100'

    const result = db.getDb().exec(sql, params.length ? params : undefined)
    const observations = result[0]
      ? result[0].values.map((row: unknown[]) => mapRow(result[0].columns, row))
      : []

    return jsonResponse(res, { observations })
  }

  // GET /api/v1/observations/:id
  if (req.method === 'GET' && path.startsWith('observations/')) {
    const id = path.slice(12) // Remove 'observations/'
    const observation = repo.getById(id)

    if (!observation) {
      return jsonResponse(res, { error: 'Not found' }, 404)
    }

    return jsonResponse(res, { observation })
  }

  // PUT /api/v1/observations/:id
  if (req.method === 'PUT' && path.startsWith('observations/')) {
    const id = path.slice(12)
    const body = (await parseBody(req)) as {
      title?: string
      narrative?: string
      facts?: string
      concepts?: string
    }

    repo.updateFields(id, body)
    const updated = repo.getById(id)

    if (!updated) {
      return jsonResponse(res, { error: 'Not found' }, 404)
    }

    return jsonResponse(res, { observation: updated })
  }

  // POST /api/v1/observations/:id/review
  if (req.method === 'POST' && path.includes('/review')) {
    const id = path.slice(12, path.indexOf('/review'))
    const body = (await parseBody(req)) as { action: 'confirm' | 'reject' | 'deprecate' | 'promote' }

    if (body.action === 'deprecate') {
      repo.updateStatus(id, 'deprecated')
    } else if (body.action === 'confirm') {
      repo.updateStatus(id, 'confirmed')
    } else if (body.action === 'reject') {
      repo.updateStatus(id, 'rejected')
    } else if (body.action === 'promote') {
      // Promote to knowledge - trigger extraction
      const observation = repo.getById(id)
      if (observation) {
        // This would trigger the extraction pipeline
        // For now, just confirm the observation
        repo.updateStatus(id, 'confirmed')
      }
    }

    const updated = repo.getById(id)
    return jsonResponse(res, { observation: updated })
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
