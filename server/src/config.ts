import { join } from 'node:path'

export const dbPath =
  process.env.DB_PATH ?? join(import.meta.dirname, '..', 'data', 'taskboard.db')
