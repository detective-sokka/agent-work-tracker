import type { IncomingMessage, ServerResponse } from 'node:http'
import { toNodeHandler } from '@modelcontextprotocol/node'
import { createMcpHandler, McpServer, type AuthInfo } from '@modelcontextprotocol/server'
import { z } from 'zod'
import { MAX_TITLE, statuses, statusTitle, type MoveResult, type Store } from './store.ts'

const MAX_BODY = 100_000

const instructions = `This is a task board shared by one person and their agents.
Only the person can approve tasks. Suggest work with add_task, then wait: never start a task that isn't approved.
To work: list_tasks with status "approved", claim_task, do the work, then finish_task.
If you can't complete a claimed task, use release_task so another agent can take it.
The person can stop or cancel a task at any time. During long work, call get_task now and then, and stop if it is no longer in progress and assigned to you.`

const taskId = z
  .string()
  .regex(/^TB-\d+$/)
  .describe('Task ID, such as TB-12')

function createServer(store: Store, agent: string) {
  const server = new McpServer({ name: 'taskboard', version: '1.0.0' }, { instructions })

  const reply = (value: unknown) => ({
    content: [{ type: 'text' as const, text: JSON.stringify(value) }],
  })
  const problem = (text: string) => ({ content: [{ type: 'text' as const, text }], isError: true })

  const replyToMove = (result: MoveResult, id: string, rule: string) => {
    if ('task' in result) return reply(result.task)
    const task = store.get(id)
    if (!task) return problem(`There is no task ${id}.`)
    const who = task.assignee ? `, assigned to ${task.assignee}` : ''
    return problem(`${rule} ${id} is now: ${statusTitle[task.status]}${who}.`)
  }

  server.registerTool(
    'list_tasks',
    {
      description: `List tasks on the board. You are "${agent}".`,
      inputSchema: z.object({
        status: z.enum(statuses).optional().describe('Only tasks with this status'),
      }),
      annotations: { readOnlyHint: true },
    },
    async ({ status }) => reply(store.list().filter((t) => !status || t.status === status)),
  )

  server.registerTool(
    'get_task',
    {
      description: 'Get one task, for example to check that it has not been stopped or cancelled.',
      inputSchema: z.object({ id: taskId }),
      annotations: { readOnlyHint: true },
    },
    async ({ id }) => {
      const task = store.get(id)
      return task ? reply(task) : problem(`There is no task ${id}.`)
    },
  )

  server.registerTool(
    'add_task',
    {
      description: 'Suggest a task. It waits for the person to approve it; do not start it yet.',
      inputSchema: z.object({ title: z.string().trim().min(1).max(MAX_TITLE) }),
    },
    async ({ title }) => reply(store.add(title, agent)),
  )

  server.registerTool(
    'claim_task',
    {
      description: 'Claim an approved task before working on it. Only one agent can claim a task.',
      inputSchema: z.object({ id: taskId }),
    },
    async ({ id }) =>
      replyToMove(store.claim(id, agent), id, 'Only approved tasks can be claimed.'),
  )

  server.registerTool(
    'finish_task',
    {
      description: 'Mark a task you claimed as done, once the work is complete.',
      inputSchema: z.object({ id: taskId }),
    },
    async ({ id }) =>
      replyToMove(store.finish(id, agent), id, 'You can only finish a task you have in progress.'),
  )

  server.registerTool(
    'release_task',
    {
      description: "Give up a task you claimed but can't complete, so another agent can take it.",
      inputSchema: z.object({ id: taskId }),
    },
    async ({ id }) =>
      replyToMove(store.release(id, agent), id, 'You can only release a task you have in progress.'),
  )

  return server
}

export function createMcp(store: Store) {
  const handler = toNodeHandler(
    createMcpHandler((ctx) => createServer(store, ctx.authInfo!.clientId), {
      onerror: (err) => console.error(err),
    }),
    { maxRequestBodySize: MAX_BODY },
  )

  return async (req: IncomingMessage & { auth?: AuthInfo }, res: ServerResponse) => {
    const token = req.headers.authorization?.match(/^Bearer (\S+)$/i)?.[1]
    const agent = token && store.agentForToken(token)
    if (!agent) {
      res.writeHead(401, { 'content-type': 'application/json', 'www-authenticate': 'Bearer' })
      res.end(JSON.stringify({ error: 'A valid agent token is required' }))
      return
    }
    req.auth = { token, clientId: agent, scopes: [] }
    await handler(req, res)
  }
}
