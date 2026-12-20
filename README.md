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

The board has two views. **Now** has two tabs: **Needs approval** (Approve or
Cancel) and **In progress**, which lists what agents are working on (Stop or
Cancel) followed by approved tasks in the order agents will pick them up (Move
to top). **History** holds Done and Cancelled tasks.

## Running it

```bash
cd web
npm install
npm run dev
```

Open http://localhost:5173.
