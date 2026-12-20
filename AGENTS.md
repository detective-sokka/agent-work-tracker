# AGENTS.md

`server/` is Go (standard library, `modernc.org/sqlite`, the official MCP SDK),
one `package main`. `web/` is React, Vite and plain CSS, built to static files.
The Go server serves the built page, the JSON API and `/mcp` on one port.

## Commands

| Task | Run in `server/` | Run in `web/` |
| --- | --- | --- |
| Type-check | `go vet ./...` | part of `npm run build` |
| Format / lint | `gofmt -l .` (must print nothing) | `npm run lint` |
| All tests | `go test ./...` | none |
| One test | `go test -run TestBlocksOtherWebsites ./...` | none |

The web code has no formatter. Match its style: no semicolons, single quotes.

## Don't test against the real board

`localhost:3000` is normally the owner's live board in Docker, with real tasks.
The Vite dev server proxies `/api` to port 3000, so `npm run dev` in `web/` also
edits those real tasks while Docker is running.

To try a change, build `web/`, then run a throwaway copy from `server/`. It serves
the built page at http://localhost:3100 and keeps its data in memory:

```bash
PORT=3100 DB_PATH=:memory: go run .
```

- Never run `docker compose down -v`: it deletes the real tasks.
- Don't rename the Compose project or its folder: the board would start with an
  empty volume.
- Don't run `docker.sh` just to rebuild: it also changes what Tailscale shares.
- The live board only picks up code changes after
  `docker compose up -d --build --wait`.

## Rules to keep

- **Only a person can approve or cancel.** Never add an MCP tool that does either.
  Page moves go through `humanMoves` and `Store.Move`; agent moves are separate
  store methods.
- **Status changes must stay atomic.** Check the status (and the assignee, for
  agents) in the `UPDATE`'s `WHERE` clause, through `Store.update`, so two agents
  can't claim one task.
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

- The server's defaults (`data/taskboard.db`, `../web/dist`) are relative to
  the folder it runs in, so run it from `server/`.
- The Docker image runs as user 1000, which owns the files in the data volume.
- `go run .` doesn't restart when Go files change; stop and rerun it.
- Node is only needed to build `web/`; the running board has no Node.
- `CREATE TABLE IF NOT EXISTS` won't change an existing database. A schema change
  needs a migration in `OpenStore`, as `created_by` has, plus an upgrade test.
- Statuses are defined in `server/store.go` (the titles, moves and SQL
  `CHECK`) and again in `web/src/tasks.ts`, with a color per theme in
  `web/src/index.css`. SQLite can't alter a `CHECK`, so a new status means
  rebuilding the table.
- The buttons in `web/src/Board.tsx` must match `humanMoves`, or the API returns 409.
- `web/README.md` is the unedited Vite template. Ignore it.

## Before finishing

There is no CI, so run these yourself:

1. `gofmt -l . && go vet ./... && go test ./...` in `server/`.
2. `npm run lint && npm run build` in `web/`.
3. For page changes, check a throwaway copy at phone width in both themes.
4. Update `README.md` if setup or the task workflow changed.
