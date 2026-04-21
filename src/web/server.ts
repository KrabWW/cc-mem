import http from 'node:http'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import type { Database } from '../db/database.js'
import type { LLMProvider } from '../llm/provider.js'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
// Static files are in src/web/static (not dist), resolve relative to dist
const staticDir = path.join(__dirname, '../../src/web/static')

export function startWebServer(db: Database, llm: LLMProvider, port: number = 3456): http.Server {
  const server = http.createServer(async (req, res) => {
    // CORS headers
    res.setHeader('Access-Control-Allow-Origin', '*')
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, OPTIONS')
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type')

    if (req.method === 'OPTIONS') {
      res.writeHead(204)
      res.end()
      return
    }

    const url = new URL(req.url || '/', `http://localhost:${port}`)

    try {
      if (url.pathname.startsWith('/api/v1/')) {
        await routeApi(req, res, url, db, llm)
      } else {
        await serveStatic(req, res, url)
      }
    } catch (err) {
      jsonResponse(res, { error: String(err) }, 500)
    }
  })

  server.listen(port, () => {
    console.error(`cc-mem UI: http://localhost:${port}`)
  })

  return server
}

function jsonResponse(res: http.ServerResponse, data: unknown, status = 200) {
  res.writeHead(status, { 'Content-Type': 'application/json' })
  res.end(JSON.stringify(data))
}

async function parseBody(req: http.IncomingMessage): Promise<unknown> {
  return new Promise((resolve) => {
    let body = ''
    req.on('data', (chunk: Buffer) => (body += chunk.toString()))
    req.on('end', () => {
      try {
        resolve(JSON.parse(body))
      } catch {
        resolve({})
      }
    })
  })
}

async function serveStatic(req: http.IncomingMessage, res: http.ServerResponse, url: URL) {
  const filePath = path.join(staticDir, url.pathname === '/' ? 'index.html' : url.pathname)
  try {
    const content = await fs.promises.readFile(filePath)
    const ext = path.extname(filePath)
    const contentType = ext === '.html' ? 'text/html' : ext === '.css' ? 'text/css' : 'text/plain'
    res.writeHead(200, { 'Content-Type': contentType })
    res.end(content)
  } catch {
    // Serve index.html for SPA routing
    try {
      const content = await fs.promises.readFile(path.join(staticDir, 'index.html'))
      res.writeHead(200, { 'Content-Type': 'text/html' })
      res.end(content)
    } catch {
      jsonResponse(res, { error: 'Not found' }, 404)
    }
  }
}

async function routeApi(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  url: URL,
  db: Database,
  llm: LLMProvider
) {
  const path = url.pathname.slice(8) // Remove '/api/v1/'

  // Observations routes
  if (path.startsWith('observations')) {
    const { handleObservations } = await import('./api/observations.js')
    return handleObservations(req, res, url, db, llm)
  }

  // Knowledge routes
  if (path.startsWith('knowledge')) {
    const { handleKnowledge } = await import('./api/knowledge.js')
    return handleKnowledge(req, res, url, db, llm)
  }

  // Projects routes
  if (path === 'projects') {
    const { handleProjects } = await import('./api/projects.js')
    return handleProjects(req, res, db)
  }

  // Stats routes
  if (path === 'stats') {
    const { handleStats } = await import('./api/stats.js')
    return handleStats(req, res, db)
  }

  jsonResponse(res, { error: 'Not found' }, 404)
}

export { jsonResponse, parseBody }
