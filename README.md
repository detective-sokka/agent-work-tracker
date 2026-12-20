# Vibe Taskboard

A web-based task board for working with AI agents. Agents queue up tasks, I
approve or cancel them, and the agents carry approved work through to done.
It's vibe coded with [Claude Code](https://claude.com/claude-code).

## The workflow

Each task has one of five statuses, shown as tabs:

| Status          | Meaning                                                    | Set by |
| --------------- | ---------------------------------------------------------- | ------ |
| **To do**       | Queued up, waiting for approval. Agents must not start it. | Agents or me |
| **Approved**    | Cleared to go. Agents can start working on it.             | Me |
| **In progress** | An agent is working on it.                                 | Agents |
| **Done**        | Finished.                                                  | Agents |
| **Cancelled**   | Not going to happen.                                       | Me |

The usual flow is **To do → Approved → In progress → Done**, with **Cancelled**
as the way out.

Approved tasks aren't ordered: any available agent can pick one up.

The board has two views. **Now** has a **Needs approval** tab and an **In
progress** tab (in-progress and approved tasks). **History** holds Done and
Cancelled tasks.

## Planned architecture

The Docker part works today. Tailscale and the tunnel come next.

```mermaid
flowchart LR
  laptop["You on laptop<br/>(browser)"]
  phone["You on phone<br/>(mobile data)"]
  local["Local agent"]
  online["Online agent"]
  tunnel["HTTPS tunnel<br/>(agent endpoint only)"]

  subgraph docker["Docker on your laptop"]
    web["Web page + API"]
    mcp["MCP endpoint<br/>(token per agent)"]
    db[("SQLite")]
    web --> db
    mcp --> db
  end

  laptop -->|localhost| web
  phone -->|Tailscale| web
  local -->|localhost| mcp
  online --> tunnel --> mcp
```

## Running it

With [Docker](https://www.docker.com/) running:

```bash
docker compose up -d --build
```

Open http://localhost:3000. Tasks are kept in a Docker volume, so they survive
restarts and rebuilds. `docker compose down -v` deletes them.

There is no login yet, so the board only accepts connections from this machine.

## Connecting an agent

Give each agent its own token. It is shown only once:

```bash
docker compose exec taskboard node src/agents.ts add "Claude"
```

Then add the board to the agent as an MCP server. For Claude Code:

```bash
claude mcp add --scope user --transport http taskboard http://localhost:3000/mcp --header "Authorization: Bearer <token>"
```

Agents can list, suggest, claim, finish and release tasks, but never approve
them. To see or remove agents, use `list` or `remove "Claude"` in place of `add`.

The token only limits what an agent does through MCP. Until the board has a
login, any program on this machine can open the page's API and approve tasks.

## Developing

Run each in its own terminal, then open http://localhost:5173. This uses its own
database in `server/data`. Stop the Docker version first, as both use port 3000.

```bash
cd server && npm install && npm run dev
```

```bash
cd web && npm install && npm run dev
```
