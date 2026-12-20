import { createHash, randomBytes } from 'node:crypto'
import { mkdirSync } from 'node:fs'
import { dirname } from 'node:path'
import { DatabaseSync } from 'node:sqlite'

export const statuses = ['todo', 'approved', 'in-progress', 'done', 'cancelled'] as const
export type Status = (typeof statuses)[number]

export const statusTitle: Record<Status, string> = {
  todo: 'To do',
  approved: 'Approved',
  'in-progress': 'In progress',
  done: 'Done',
  cancelled: 'Cancelled',
}

export const MAX_TITLE = 200

export type Task = {
  id: string
  title: string
  // The agent that suggested the task; null when it was added from the page.
  createdBy: string | null
  // The agent that claimed the task.
  assignee: string | null
  status: Status
  updatedAt: number
}

type Row = {
  id: number
  title: string
  created_by: string | null
  assignee: string | null
  status: Status
  updated_at: number
}

// Moves a person can make from the page. Agents have their own methods below,
// and none of them may approve a task.
const humanMoves: Record<Status, Status[]> = {
  todo: ['approved', 'cancelled'],
  approved: ['done', 'cancelled'],
  'in-progress': ['done', 'todo', 'cancelled'],
  done: [],
  cancelled: ['todo'],
}

export type MoveResult = { task: Task } | { error: 'not-found' | 'not-allowed' }

// Tokens are long and random, so a plain hash is enough to store them safely.
const hashToken = (token: string) => createHash('sha256').update(token).digest('hex')

const toTask = (row: Row): Task => ({
  id: `TB-${row.id}`,
  title: row.title,
  createdBy: row.created_by,
  assignee: row.assignee,
  status: row.status,
  updatedAt: row.updated_at,
})

export function openStore(path: string) {
  if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true })
  const db = new DatabaseSync(path, { timeout: 5000 })
  db.exec(`
    PRAGMA journal_mode = WAL;
    CREATE TABLE IF NOT EXISTS tasks (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      title TEXT NOT NULL,
      assignee TEXT,
      status TEXT NOT NULL DEFAULT 'todo'
        CHECK (status IN ('todo', 'approved', 'in-progress', 'done', 'cancelled')),
      updated_at INTEGER NOT NULL
    ) STRICT;
    CREATE TABLE IF NOT EXISTS agents (
      name TEXT PRIMARY KEY COLLATE NOCASE,
      token_hash TEXT NOT NULL UNIQUE,
      created_at INTEGER NOT NULL
    ) STRICT;
  `)
  const columns = db.prepare('PRAGMA table_info(tasks)').all()
  if (!columns.some((c) => c.name === 'created_by')) {
    db.exec('ALTER TABLE tasks ADD COLUMN created_by TEXT')
  }

  const selectAll = db.prepare('SELECT * FROM tasks ORDER BY id')
  const selectOne = db.prepare('SELECT * FROM tasks WHERE id = ?')
  const insert = db.prepare(
    'INSERT INTO tasks (title, created_by, updated_at) VALUES (?, ?, ?) RETURNING *',
  )
  const update = db.prepare(
    'UPDATE tasks SET status = ?, assignee = ?, updated_at = ? WHERE id = ? RETURNING *',
  )
  const claim = db.prepare(`
    UPDATE tasks SET status = 'in-progress', assignee = ?, updated_at = ?
    WHERE id = ? AND status = 'approved' RETURNING *
  `)
  const finish = db.prepare(`
    UPDATE tasks SET status = 'done', updated_at = ?
    WHERE id = ? AND status = 'in-progress' AND assignee = ? RETURNING *
  `)
  const release = db.prepare(`
    UPDATE tasks SET status = 'approved', assignee = NULL, updated_at = ?
    WHERE id = ? AND status = 'in-progress' AND assignee = ? RETURNING *
  `)
  const insertAgent = db.prepare(
    'INSERT INTO agents (name, token_hash, created_at) VALUES (?, ?, ?) ON CONFLICT DO NOTHING',
  )
  const selectAgents = db.prepare('SELECT name, created_at AS createdAt FROM agents ORDER BY name')
  const selectAgentByToken = db.prepare('SELECT name FROM agents WHERE token_hash = ?')
  const deleteAgent = db.prepare('DELETE FROM agents WHERE name = ?')

  const rowIdOf = (id: string) => Number(id.replace(/^TB-/, ''))
  const get = (id: string) => {
    const row = selectOne.get(rowIdOf(id)) as Row | undefined
    return row && toTask(row)
  }
  const result = (row: unknown, id: string): MoveResult =>
    row ? { task: toTask(row as Row) } : { error: get(id) ? 'not-allowed' : 'not-found' }

  return {
    list: () => (selectAll.all() as Row[]).map(toTask),

    get,

    add: (title: string, createdBy: string | null = null) =>
      toTask(insert.get(title, createdBy, Date.now()) as Row),

    move(id: string, status: Status): MoveResult {
      const task = get(id)
      if (!task) return { error: 'not-found' }
      if (!humanMoves[task.status].includes(status)) return { error: 'not-allowed' }
      const assignee = status === 'todo' ? null : task.assignee
      return result(update.get(status, assignee, Date.now(), rowIdOf(id)), id)
    },

    claim: (id: string, agent: string) => result(claim.get(agent, Date.now(), rowIdOf(id)), id),
    finish: (id: string, agent: string) => result(finish.get(Date.now(), rowIdOf(id), agent), id),
    // Back to Approved, not To do: it was already approved, so another agent may take it.
    release: (id: string, agent: string) => result(release.get(Date.now(), rowIdOf(id), agent), id),

    // Returns the token, which can't be read back later, or null if the name is taken.
    addAgent(name: string): string | null {
      const token = `tb_${randomBytes(32).toString('base64url')}`
      return insertAgent.run(name, hashToken(token), Date.now()).changes ? token : null
    },
    listAgents: () => selectAgents.all() as { name: string; createdAt: number }[],
    removeAgent: (name: string) => deleteAgent.run(name).changes > 0,
    agentForToken: (token: string) =>
      (selectAgentByToken.get(hashToken(token)) as { name: string } | undefined)?.name ?? null,

    close: () => db.close(),
  }
}

export type Store = ReturnType<typeof openStore>
