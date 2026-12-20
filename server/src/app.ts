import { readFile } from 'node:fs/promises'
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import { extname, join, resolve, sep } from 'node:path'
import { createMcp } from './mcp.ts'
import { MAX_TITLE, type Status, type Store } from './store.ts'

const MAX_BODY = 10_000

const contentTypes: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
}

class HttpError extends Error {
  status: number
  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

export function createApp({
  store,
  webDir,
  allowedHosts = [],
}: {
  store: Store
  webDir: string
  allowedHosts?: string[]
}) {
  const hosts = new Set(['localhost', '127.0.0.1', '[::1]', ...allowedHosts])
  const handleMcp = createMcp(store)

  return createServer(async (req, res) => {
    try {
      // There is no login yet, so reject unknown host names: otherwise a website
      // could point its own domain at this machine and use the API (DNS rebinding).
      const host = (req.headers.host ?? '').replace(/:\d+$/, '').toLowerCase()
      if (!hosts.has(host)) throw new HttpError(403, 'Host not allowed')

      const path = (req.url ?? '/').split('?')[0]
      if (path === '/mcp') await handleMcp(req, res)
      else if (path.startsWith('/api/')) await handleApi(req, res, path, store)
      else await serveFile(req, res, path, webDir)
    } catch (err) {
      const status = err instanceof HttpError ? err.status : 500
      if (status === 500) console.error(err)
      if (res.headersSent) return res.destroy()
      sendJson(res, status, { error: status === 500 ? 'Server error' : (err as Error).message })
    }
  })
}

async function handleApi(req: IncomingMessage, res: ServerResponse, path: string, store: Store) {
  if (path === '/api/health' && req.method === 'GET') return sendJson(res, 200, { ok: true })

  if (path === '/api/tasks') {
    if (req.method === 'GET') return sendJson(res, 200, store.list())
    if (req.method === 'POST') {
      const body = await readJson(req)
      const title = text(body.title, 'title', MAX_TITLE)
      if (!title) throw new HttpError(400, 'title is required')
      return sendJson(res, 201, store.add(title))
    }
    throw new HttpError(405, 'Method not allowed')
  }

  const match = path.match(/^\/api\/tasks\/(TB-\d+)$/)
  if (match) {
    if (req.method !== 'PATCH') throw new HttpError(405, 'Method not allowed')
    const body = await readJson(req)
    const result = store.move(match[1], body.status as Status)
    if ('task' in result) return sendJson(res, 200, result.task)
    if (result.error === 'not-found') throw new HttpError(404, 'Task not found')
    throw new HttpError(409, 'That status change is not allowed')
  }

  throw new HttpError(404, 'Not found')
}

function text(value: unknown, name: string, max: number): string | null {
  if (value === undefined || value === null) return null
  if (typeof value !== 'string') throw new HttpError(400, `${name} must be text`)
  const trimmed = value.trim()
  if (trimmed.length > max) throw new HttpError(400, `${name} is longer than ${max} characters`)
  return trimmed || null
}

async function readJson(req: IncomingMessage): Promise<Record<string, unknown>> {
  // Requiring JSON also stops other websites from posting here: browsers must ask
  // permission before sending it across sites, and this server never grants it.
  if (req.headers['content-type']?.split(';')[0].trim() !== 'application/json') {
    throw new HttpError(415, 'Send JSON')
  }
  const chunks: Buffer[] = []
  let size = 0
  for await (const chunk of req) {
    size += chunk.length
    if (size > MAX_BODY) throw new HttpError(413, 'Request too large')
    chunks.push(chunk)
  }
  let body: unknown
  try {
    body = JSON.parse(Buffer.concat(chunks).toString('utf8'))
  } catch {
    throw new HttpError(400, 'Invalid JSON')
  }
  if (typeof body !== 'object' || body === null || Array.isArray(body)) {
    throw new HttpError(400, 'Expected a JSON object')
  }
  return body as Record<string, unknown>
}

async function serveFile(
  req: IncomingMessage,
  res: ServerResponse,
  path: string,
  webDir: string,
) {
  if (req.method !== 'GET' && req.method !== 'HEAD') throw new HttpError(405, 'Method not allowed')
  const root = resolve(webDir)
  let file: string
  try {
    file = resolve(join(root, decodeURIComponent(path === '/' ? '/index.html' : path)))
  } catch {
    throw new HttpError(400, 'Bad path')
  }
  if (!file.startsWith(root + sep)) throw new HttpError(404, 'Not found')
  const data = await readFile(file).catch(() => {
    throw new HttpError(404, 'Not found')
  })
  res.writeHead(200, {
    'content-type': contentTypes[extname(file)] ?? 'application/octet-stream',
    // Built assets have a hash in their name; everything else must be rechecked.
    'cache-control': path.startsWith('/assets/') ? 'max-age=31536000, immutable' : 'no-cache',
  })
  res.end(req.method === 'HEAD' ? undefined : data)
}

function sendJson(res: ServerResponse, status: number, body: unknown) {
  res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store' })
  res.end(JSON.stringify(body))
}
