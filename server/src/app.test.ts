import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { request } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, before, test } from 'node:test'
import { createApp } from './app.ts'
import { openStore } from './store.ts'

const dir = mkdtempSync(join(tmpdir(), 'taskboard-'))
const webDir = join(dir, 'web')
mkdirSync(webDir)
writeFileSync(join(webDir, 'index.html'), '<h1>Board</h1>')
writeFileSync(join(dir, 'secret.txt'), 'secret')

const store = openStore(':memory:')
const app = createApp({ store, webDir })
let port = 0

before(async () => {
  await new Promise<void>((done) => app.listen(0, '127.0.0.1', done))
  port = (app.address() as AddressInfo).port
})

after(() => {
  app.close()
  app.closeAllConnections()
  store.close()
  rmSync(dir, { recursive: true })
})

// node:http rather than fetch, which rewrites the Host header and the path.
function send(method: string, path: string, body?: unknown, headers: Record<string, string> = {}) {
  return new Promise<{ status: number; text: string }>((done, fail) => {
    const req = request(
      {
        port,
        host: '127.0.0.1',
        method,
        path,
        headers: { 'content-type': 'application/json', ...headers },
      },
      (res) => {
        let text = ''
        res.on('data', (c) => (text += c))
        res.on('end', () => done({ status: res.statusCode!, text }))
      },
    )
    req.on('error', fail)
    req.end(body === undefined ? undefined : JSON.stringify(body))
  })
}

const addTask = async () => JSON.parse((await send('POST', '/api/tasks', { title: 'A task' })).text).id

test('new tasks always start as To do', async () => {
  const res = await send('POST', '/api/tasks', { title: '  Write docs ', status: 'approved' })
  assert.equal(res.status, 201)
  const task = JSON.parse(res.text)
  assert.equal(task.title, 'Write docs')
  assert.equal(task.status, 'todo')
  assert.ok(JSON.parse((await send('GET', '/api/tasks')).text).some((t: any) => t.id === task.id))
})

test('rejects bad input', async () => {
  assert.equal((await send('POST', '/api/tasks', { title: ' ' })).status, 400)
  assert.equal((await send('POST', '/api/tasks', { title: 5 })).status, 400)
  assert.equal((await send('POST', '/api/tasks', { title: 'x'.repeat(201) })).status, 400)
  assert.equal((await send('POST', '/api/tasks', { title: 'x'.repeat(20_000) })).status, 413)
  assert.equal((await send('PATCH', '/api/tasks/TB-999', { status: 'approved' })).status, 404)
})

test('only allows the moves the page offers', async () => {
  const id = await addTask()
  const move = async (status: unknown) => (await send('PATCH', `/api/tasks/${id}`, { status })).status
  assert.equal(await move('done'), 409)
  assert.equal(await move('nonsense'), 409)
  assert.equal(await move('approved'), 200)
  assert.equal(await move('in-progress'), 409)
  assert.equal(await move('cancelled'), 200)
  assert.equal(await move('approved'), 409)
  assert.equal(await move('todo'), 200)
})

test('a person can mark approved and in-progress tasks done', async () => {
  store.addAgent('Helper')
  for (const claimed of [false, true]) {
    const id = await addTask()
    await send('PATCH', `/api/tasks/${id}`, { status: 'approved' })
    if (claimed) store.claim(id, 'Helper')
    const res = await send('PATCH', `/api/tasks/${id}`, { status: 'done' })
    assert.equal(res.status, 200)
    assert.equal(JSON.parse(res.text).status, 'done')
  }
})

test('blocks other websites', async () => {
  assert.equal((await send('GET', '/api/tasks', undefined, { host: 'evil.example' })).status, 403)
  const plain = await send('POST', '/api/tasks', { title: 'x' }, { 'content-type': 'text/plain' })
  assert.equal(plain.status, 415)
})

test('serves the page but nothing outside its folder', async () => {
  assert.equal((await send('GET', '/')).text, '<h1>Board</h1>')
  assert.equal((await send('GET', '/../secret.txt')).status, 404)
  assert.equal((await send('GET', '/..%2fsecret.txt')).status, 404)
})
