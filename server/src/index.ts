import { join } from 'node:path'
import { createApp } from './app.ts'
import { openStore } from './store.ts'

const root = join(import.meta.dirname, '..')
const port = Number(process.env.PORT ?? 3000)
// Local only by default. Docker sets 0.0.0.0 and limits access when publishing the port.
const host = process.env.HOST ?? '127.0.0.1'

const store = openStore(process.env.DB_PATH ?? join(root, 'data', 'taskboard.db'))
const app = createApp({
  store,
  webDir: process.env.WEB_DIR ?? join(root, '..', 'web', 'dist'),
  allowedHosts: (process.env.ALLOWED_HOSTS ?? '')
    .split(',')
    .map((h) => h.trim().toLowerCase())
    .filter(Boolean),
})

app.listen(port, host, () => console.log(`Task board on http://localhost:${port}`))

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, () => {
    app.close(() => {
      store.close()
      process.exit(0)
    })
    app.closeAllConnections()
  })
}
