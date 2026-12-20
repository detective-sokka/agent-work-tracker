import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import type { AddressInfo } from 'node:net'
import { DatabaseSync } from 'node:sqlite'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, before, test } from 'node:test'
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client'
import { createApp } from './app.ts'
import { openStore } from './store.ts'

const store = openStore(':memory:')
const app = createApp({ store, webDir: '.' })
const clients: Client[] = []
let url: URL

before(async () => {
  await new Promise<void>((done) => app.listen(0, '127.0.0.1', done))
  url = new URL(`http://127.0.0.1:${(app.address() as AddressInfo).port}/mcp`)
})

after(async () => {
  await Promise.all(clients.map((c) => c.close()))
  app.close()
  app.closeAllConnections()
  store.close()
})

async function connect(name: string) {
  const token = store.addAgent(name)
  const client = new Client({ name: 'test', version: '1.0.0' })
  await client.connect(
    new StreamableHTTPClientTransport(url, {
      requestInit: { headers: { authorization: `Bearer ${token}` } },
    }),
  )
  clients.push(client)
  const call = async (tool: string, args: Record<string, unknown> = {}) => {
    const res = await client.callTool({ name: tool, arguments: args })
    const text = (res.content as { text: string }[])[0].text
    return { isError: res.isError === true, text, data: res.isError ? null : JSON.parse(text) }
  }
  return { client, call }
}

test('an agent takes a task from suggestion to done', async () => {
  const { client, call } = await connect('Worker')
  const tools = (await client.listTools()).tools.map((t) => t.name)
  assert.ok(!tools.some((t) => /approve|cancel/.test(t)))

  const { data: task } = await call('add_task', { title: 'Write docs' })
  assert.equal(task.status, 'todo')
  assert.equal(task.createdBy, 'Worker')
  assert.ok((await call('claim_task', { id: task.id })).isError, 'claimed before approval')

  store.move(task.id, 'approved')
  assert.equal((await call('claim_task', { id: task.id })).data.assignee, 'Worker')
  assert.equal((await call('finish_task', { id: task.id })).data.status, 'done')
})

test('agents cannot take or finish each other’s tasks', async () => {
  const a = await connect('A')
  const b = await connect('B')
  const { id } = store.add('Shared')
  store.move(id, 'approved')

  const claims = await Promise.all([a.call('claim_task', { id }), b.call('claim_task', { id })])
  assert.equal(claims.filter((c) => c.isError).length, 1)
  const [winner, loser] = claims[0].isError ? [b, a] : [a, b]
  assert.ok((await loser.call('finish_task', { id })).isError)
  assert.ok((await loser.call('release_task', { id })).isError)

  assert.equal((await winner.call('release_task', { id })).data.assignee, null)
  assert.equal((await loser.call('claim_task', { id })).data.status, 'in-progress')
})

test('a stopped task cannot be finished', async () => {
  const { call } = await connect('Stopped')
  const { id } = store.add('Stop me')
  store.move(id, 'approved')
  await call('claim_task', { id })
  store.move(id, 'todo')
  assert.equal((await call('get_task', { id })).data.assignee, null)
  const res = await call('finish_task', { id })
  assert.ok(res.isError)
  assert.match(res.text, /is now: To do/)
})

test('needs a valid token, and removing an agent stops it at once', async () => {
  const post = async (authorization?: string) =>
    (await fetch(url, { method: 'POST', headers: authorization ? { authorization } : {} })).status
  assert.equal(await post(), 401)
  assert.equal(await post('Bearer wrong'), 401)

  const { call } = await connect('Removed')
  assert.equal(store.addAgent('removed'), null)
  assert.ok(!(await call('list_tasks')).isError)
  store.removeAgent('Removed')
  await assert.rejects(call('list_tasks'))
})

test('upgrades a database made before agents existed', () => {
  const dir = mkdtempSync(join(tmpdir(), 'taskboard-'))
  const path = join(dir, 'old.db')
  const old = new DatabaseSync(path)
  old.exec(`
    CREATE TABLE tasks (id INTEGER PRIMARY KEY AUTOINCREMENT, title TEXT NOT NULL, assignee TEXT,
      status TEXT NOT NULL DEFAULT 'todo', updated_at INTEGER NOT NULL) STRICT;
    INSERT INTO tasks (title, updated_at) VALUES ('Old task', 1);
  `)
  old.close()
  for (let i = 0; i < 2; i++) {
    const upgraded = openStore(path)
    assert.equal(upgraded.list()[0].title, 'Old task')
    assert.equal(upgraded.list()[0].createdBy, null)
    upgraded.close()
  }
  rmSync(dir, { recursive: true })
})
