export type Status = 'todo' | 'approved' | 'in-progress' | 'done' | 'cancelled'

export type Task = {
  id: string
  title: string
  // The agent that suggested the task; null when it was added from the page.
  createdBy: string | null
  // The agent that claimed the task.
  assignee: string | null
  status: Status
  // When the status last changed; History lists newest first.
  updatedAt: number
}

export const statusTitle: Record<Status, string> = {
  todo: 'To do',
  approved: 'Approved',
  'in-progress': 'In progress',
  done: 'Done',
  cancelled: 'Cancelled',
}

async function api<T>(path: string, method = 'GET', body?: unknown): Promise<T> {
  let res: Response
  try {
    res = await fetch(path, {
      method,
      headers: body ? { 'content-type': 'application/json' } : undefined,
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(10_000),
    })
  } catch {
    throw new Error("Can't reach the board's server.")
  }
  const data = await res.json().catch(() => null)
  if (!res.ok || data === null) throw new Error(data?.error ?? "Can't reach the board's server.")
  return data
}

export const fetchTasks = () => api<Task[]>('/api/tasks')
export const addTask = (title: string) => api<Task>('/api/tasks', 'POST', { title })
export const moveTask = (id: string, status: Status) =>
  api<Task>(`/api/tasks/${id}`, 'PATCH', { status })
