export type Status = 'todo' | 'approved' | 'in-progress' | 'done' | 'cancelled'

export type Task = {
  id: string
  title: string
  assignee: string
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

const minutesAgo = (m: number) => Date.now() - m * 60_000

// Placeholder data until there is a backend. Array order is the Up next queue order.
export const sampleTasks: Task[] = [
  { id: 'TB-1', title: 'Set up the API server', assignee: 'Claude', status: 'todo', updatedAt: minutesAgo(5) },
  { id: 'TB-2', title: 'Design the task data model', assignee: 'Claude', status: 'todo', updatedAt: minutesAgo(8) },
  { id: 'TB-3', title: 'Add task creation form', assignee: 'Agent 2', status: 'todo', updatedAt: minutesAgo(12) },
  { id: 'TB-4', title: 'Persist tasks to SQLite', assignee: 'Agent 2', status: 'approved', updatedAt: minutesAgo(20) },
  { id: 'TB-5', title: 'Expose the board on the local network', assignee: 'Claude', status: 'approved', updatedAt: minutesAgo(25) },
  { id: 'TB-6', title: 'Build the task board UI', assignee: 'Claude', status: 'in-progress', updatedAt: minutesAgo(30) },
  { id: 'TB-7', title: 'Scaffold the Vite frontend', assignee: 'Claude', status: 'done', updatedAt: minutesAgo(90) },
  { id: 'TB-8', title: 'Add light and dark themes', assignee: 'Claude', status: 'done', updatedAt: minutesAgo(60) },
  { id: 'TB-9', title: 'Rewrite the app in a new framework', assignee: 'Agent 2', status: 'cancelled', updatedAt: minutesAgo(45) },
]
