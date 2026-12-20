import { mkdirSync } from 'node:fs'
import { dirname } from 'node:path'
import { DatabaseSync } from 'node:sqlite'

export type Status = 'todo' | 'approved' | 'in-progress' | 'done' | 'cancelled'

export type Task = {
  id: string
  title: string
  assignee: string | null
  status: Status
  updatedAt: number
}

type Row = {
  id: number
  title: string
  assignee: string | null
  status: Status
  updated_at: number
}

// Moves a person can make from the page. Agents will get their own set
// (approved → in-progress → done), which must never include approving.
const humanMoves: Record<Status, Status[]> = {
  todo: ['approved', 'cancelled'],
  approved: ['cancelled'],
  'in-progress': ['todo', 'cancelled'],
  done: [],
  cancelled: ['todo'],
}

export type MoveResult = { task: Task } | { error: 'not-found' | 'not-allowed' }

const toTask = (row: Row): Task => ({
  id: `TB-${row.id}`,
  title: row.title,
  assignee: row.assignee,
  status: row.status,
  updatedAt: row.updated_at,
})

export function openStore(path: string) {
  if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true })
  const db = new DatabaseSync(path)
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
  `)

  const selectAll = db.prepare('SELECT * FROM tasks ORDER BY id')
  const selectOne = db.prepare('SELECT * FROM tasks WHERE id = ?')
  const insert = db.prepare(
    'INSERT INTO tasks (title, assignee, updated_at) VALUES (?, ?, ?) RETURNING *',
  )
  const update = db.prepare('UPDATE tasks SET status = ?, updated_at = ? WHERE id = ? RETURNING *')

  return {
    list: () => (selectAll.all() as Row[]).map(toTask),

    add: (title: string, assignee: string | null) =>
      toTask(insert.get(title, assignee, Date.now()) as Row),

    move(id: string, status: Status): MoveResult {
      const rowId = Number(id.replace(/^TB-/, ''))
      const row = selectOne.get(rowId) as Row | undefined
      if (!row) return { error: 'not-found' }
      if (!humanMoves[row.status].includes(status)) return { error: 'not-allowed' }
      return { task: toTask(update.get(status, Date.now(), rowId) as Row) }
    },

    close: () => db.close(),
  }
}

export type Store = ReturnType<typeof openStore>
