import { useState } from 'react'
import { manualStatuses, sampleTasks, statusTitle, statuses, type Status, type Task } from './tasks'

function Board() {
  const [tasks, setTasks] = useState<Task[]>(sampleTasks)
  const [activeTab, setActiveTab] = useState<Status>('pending')

  const setStatus = (id: string, status: Status) => {
    setTasks((prev) => prev.map((t) => (t.id === id ? { ...t, status } : t)))
  }

  const visible = tasks.filter((t) => t.status === activeTab)

  return (
    <>
      <nav className="tabs" role="tablist">
        {statuses.map(({ status, title }) => (
          <button
            key={status}
            role="tab"
            aria-selected={status === activeTab}
            className="tab"
            style={{ '--tab-color': `var(--${status})` } as React.CSSProperties}
            onClick={() => setActiveTab(status)}
          >
            {title}
            <span className="tab-count">{tasks.filter((t) => t.status === status).length}</span>
          </button>
        ))}
      </nav>

      <section className="task-list" role="tabpanel">
        {visible.map((task) => (
          <TaskRow key={task.id} task={task} onStatusChange={setStatus} />
        ))}
        {visible.length === 0 && (
          <p className="task-list-empty">No {statusTitle(activeTab).toLowerCase()} tasks.</p>
        )}
      </section>
    </>
  )
}

function TaskRow({
  task,
  onStatusChange,
}: {
  task: Task
  onStatusChange: (id: string, status: Status) => void
}) {
  const initials = task.assignee
    .split(' ')
    .map((w) => w[0])
    .join('')
    .slice(0, 2)
    .toUpperCase()

  // In progress and Done are set by agents, so they appear only to show a task's current state.
  const isManual = manualStatuses.includes(task.status)

  return (
    <article
      className="task"
      style={{ '--task-color': `var(--${task.status})` } as React.CSSProperties}
    >
      <div className="task-main">
        <p className="task-title">{task.title}</p>
        <div className="task-meta">
          <span className="task-id">{task.id}</span>
          <span className="task-assignee" title={task.assignee}>
            {initials}
          </span>
          <span className="task-assignee-name">{task.assignee}</span>
        </div>
      </div>
      <select
        className="task-status"
        aria-label={`Status of ${task.id}`}
        value={task.status}
        onChange={(e) => onStatusChange(task.id, e.target.value as Status)}
      >
        {!isManual && (
          <option value={task.status} disabled>
            {statusTitle(task.status)}
          </option>
        )}
        {manualStatuses.map((status) => (
          <option key={status} value={status}>
            {statusTitle(status)}
          </option>
        ))}
      </select>
    </article>
  )
}

export default Board
