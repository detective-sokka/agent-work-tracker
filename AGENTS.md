# AGENTS.md

Two separate npm packages, with no root `package.json`: `server/` (Node 26,
`node:http`, `node:sqlite`, MCP) and `web/` (React, Vite, plain CSS). One server
process serves the built page, the JSON API and `/mcp`.

## Commands

| Task | Run in `server/` | Run in `web/` |
| --- | --- | --- |
| Type-check | `npm run check` | part of `npm run build` |
| Lint | none | `npm run lint` |
| All tests | `npm test` | none |
| One test file | `node --test src/mcp.test.ts` | none |
| One test | `node --test --test-name-pattern="blocks other websites" src/app.test.ts` | none |

There is no formatter. Match the existing style: no semicolons, single quotes.

## Don't test against the real board

`localhost:3000` is normally the owner's live board in Docker, with real tasks.
The Vite dev server proxies `/api` to port 3000, so `npm run dev` in `web/` also
edits those real tasks while Docker is running.

To try a change, build `web/`, then run a throwaway copy from `server/`. It serves
the built page at http://localhost:3100 and keeps its data in memory:

```bash
PORT=3100 DB_PATH=:memory: npm start
```

- Never run `docker compose down -v`: it deletes the real tasks.
- Don't rename the Compose project or its folder: the board would start with an
  empty volume.
- Don't run `docker.sh` just to rebuild: it also changes what Tailscale shares.
- The live board only picks up code changes after
  `docker compose up -d --build --wait`.

## Rules to keep

- **Only a person can approve or cancel.** Never add an MCP tool that does either.
  Page moves go through `humanMoves` and `store.move`; agent moves are separate
  store methods.
- **Agent moves must stay atomic.** Check status and assignee in the `UPDATE`'s
  `WHERE` clause, not in a read beforehand, so two agents can't claim one task.
- **There is no login**, so these protect the API. Don't loosen them:
  - Compose publishes the port on `127.0.0.1` only.
  - Requests with an unknown `Host` are refused. Extra hosts go in `ALLOWED_HOSTS`
    in `.env`, which is not committed.
  - Writes to `/api` must be `application/json`, and no CORS headers are sent.
- Agent tokens are stored only as hashes. Never log or commit a token.

## Working agreements

- Commit and push only when asked. Working directly on `main` is fine for now.
- Ask before adding a dependency.

## Gotchas

- Node runs the server's TypeScript directly: no enums, parameter properties or
  namespaces, and relative imports need the `.ts` extension.
- `CREATE TABLE IF NOT EXISTS` won't change an existing database. A schema change
  needs a migration in `openStore`, as `created_by` has, plus an upgrade test.
- Statuses are defined in `server/src/store.ts` (the list, titles, moves and SQL
  `CHECK`) and again in `web/src/tasks.ts`, with a color per theme in
  `web/src/index.css`. SQLite can't alter a `CHECK`, so a new status means
  rebuilding the table.
- The buttons in `web/src/Board.tsx` must match `humanMoves`, or the API returns 409.
- `web/README.md` is the unedited Vite template. Ignore it.

## Before finishing

There is no CI, so run these yourself:

1. `npm run check && npm test` in `server/`.
2. `npm run lint && npm run build` in `web/`.
3. For page changes, check a throwaway copy at phone width in both themes.
4. Update `README.md` if setup or the task workflow changed.
