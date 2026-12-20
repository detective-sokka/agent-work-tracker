export type Status = 'pending' | 'approved' | 'in-progress' | 'done' | 'denied'

export type Task = {
  id: string
  title: string
  assignee: string
  status: Status
}

export const statuses: { status: Status; title: string }[] = [
  { status: 'pending', title: 'Pending' },
  { status: 'approved', title: 'Approved' },
  { status: 'in-progress', title: 'In progress' },
  { status: 'done', title: 'Done' },
  { status: 'denied', title: 'Denied' },
]

// Statuses a person sets by hand; agents move tasks to In progress and Done.
export const manualStatuses: Status[] = ['pending', 'approved', 'denied']

export const statusTitle = (status: Status) =>
  statuses.find((s) => s.status === status)?.title ?? status

// Placeholder data until there is a backend.
export const sampleTasks: Task[] = [
  { id: 'TB-1', title: 'Set up the API server', assignee: 'Claude', status: 'pending' },
  { id: 'TB-2', title: 'Design the task data model', assignee: 'Claude', status: 'pending' },
  { id: 'TB-3', title: 'Add task creation form', assignee: 'Agent 2', status: 'pending' },
  { id: 'TB-4', title: 'Persist tasks to SQLite', assignee: 'Agent 2', status: 'approved' },
  { id: 'TB-5', title: 'Expose the board on the local network', assignee: 'Claude', status: 'approved' },
  { id: 'TB-6', title: 'Build the task board UI', assignee: 'Claude', status: 'in-progress' },
  { id: 'TB-7', title: 'Scaffold the Vite frontend', assignee: 'Claude', status: 'done' },
  { id: 'TB-8', title: 'Add light and dark themes', assignee: 'Claude', status: 'done' },
  { id: 'TB-9', title: 'Rewrite the app in a new framework', assignee: 'Agent 2', status: 'denied' },
]
