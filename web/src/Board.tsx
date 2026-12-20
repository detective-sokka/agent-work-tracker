import { useState, type ReactNode } from 'react'
import { sampleTasks, statusTitle, type Status, type Task } from './tasks'

type View = 'now' | 'history'
type NowTab = 'approval' | 'progress'

function Board() {
  const [tasks, setTasks] = useState<Task[]>(sampleTasks)
  const [view, setView] = useState<View>('now')
  const [nowTab, setNowTab] = useState<NowTab>('approval')

  // A task that changes status goes to the back of the list, so newly approved
  // tasks join the end of the queue.
  const setStatus = (id: string, status: Status) => {
    setTasks((prev) => {
      const task = prev.find((t) => t.id === id)
      if (!task) return prev
      return [...prev.filter((t) => t.id !== id), { ...task, status, updatedAt: Date.now() }]
    })
  }

  const moveToTop = (id: string) => {
    setTasks((prev) => {
      const task = prev.find((t) => t.id === id)
      return task ? [task, ...prev.filter((t) => t.id !== id)] : prev
    })
  }

  const byStatus = (status: Status) => tasks.filter((t) => t.status === status)
  const needsApproval = byStatus('todo')
  const inProgress = byStatus('in-progress')
  // Approved tasks wait in queue order for an agent to pick them up.
  const queued = byStatus('approved')
  const history = tasks
    .filter((t) => t.status === 'done' || t.status === 'cancelled')
    .sort((a, b) => b.updatedAt - a.updatedAt)

  const views: { id: View; title: string; count: number }[] = [
    { id: 'now', title: 'Now', count: needsApproval.length + inProgress.length + queued.length },
    { id: 'history', title: 'History', count: history.length },
  ]

  const nowTabs: { id: NowTab; title: string; status: Status; count: number }[] = [
    { id: 'approval', title: 'Needs approval', status: 'todo', count: needsApproval.length },
    {
      id: 'progress',
      title: 'In progress',
      status: 'in-progress',
      count: inProgress.length + queued.length,
    },
  ]

  const cancelButton = (task: Task) => (
    <button className="btn btn--cancel" onClick={() => setStatus(task.id, 'cancelled')}>
      Cancel
    </button>
  )

  return (
    <>
      <nav className="tabs" role="tablist">
        {views.map((v) => (
          <button
            key={v.id}
            role="tab"
            aria-selected={v.id === view}
            className="tab"
            onClick={() => setView(v.id)}
          >
            {v.title}
            <span className="tab-count">{v.count}</span>
          </button>
        ))}
      </nav>

      {view === 'now' ? (
        <div role="tabpanel">
          <nav className="subtabs" role="tablist">
            {nowTabs.map((t) => (
              <button
                key={t.id}
                role="tab"
                aria-selected={t.id === nowTab}
                className="subtab"
                style={{ '--subtab-color': `var(--${t.status})` } as React.CSSProperties}
                onClick={() => setNowTab(t.id)}
              >
                {t.title}
                <span className="subtab-count">{t.count}</span>
              </button>
            ))}
          </nav>

          {nowTab === 'approval' ? (
            <div className="task-list" role="tabpanel">
              {needsApproval.map((task) => (
                <TaskRow key={task.id} task={task}>
                  <button
                    className="btn btn--approve"
                    onClick={() => setStatus(task.id, 'approved')}
                  >
                    Approve
                  </button>
                  {cancelButton(task)}
                </TaskRow>
              ))}
              {needsApproval.length === 0 && (
                <p className="empty">Nothing waiting for your approval.</p>
              )}
            </div>
          ) : (
            <div className="task-list" role="tabpanel">
              {inProgress.map((task) => (
                <TaskRow key={task.id} task={task} showStatus>
                  <button
                    className="btn"
                    title="Send back to To do"
                    onClick={() => setStatus(task.id, 'todo')}
                  >
                    Stop
                  </button>
                  {cancelButton(task)}
                </TaskRow>
              ))}
              {queued.map((task, i) => (
                <TaskRow key={task.id} task={task} position={i + 1} showStatus>
                  {i > 0 && (
                    <button className="btn" onClick={() => moveToTop(task.id)}>
                      Move to top
                    </button>
                  )}
                  {cancelButton(task)}
                </TaskRow>
              ))}
              {inProgress.length + queued.length === 0 && (
                <p className="empty">Nothing in progress or approved.</p>
              )}
            </div>
          )}
        </div>
      ) : (
        <div className="task-list" role="tabpanel">
          {history.map((task) => (
            <TaskRow key={task.id} task={task} showStatus>
              {task.status === 'cancelled' && (
                <button
                  className="btn"
                  title="Send back to To do"
                  onClick={() => setStatus(task.id, 'todo')}
                >
                  Restore
                </button>
              )}
            </TaskRow>
          ))}
          {history.length === 0 && <p className="empty">Nothing finished or cancelled yet.</p>}
        </div>
      )}
    </>
  )
}

function TaskRow({
  task,
  position,
  showStatus = false,
  children,
}: {
  task: Task
  position?: number
  showStatus?: boolean
  children?: ReactNode
}) {
  const initials = task.assignee
    .split(' ')
    .map((w) => w[0])
    .join('')
    .slice(0, 2)
    .toUpperCase()

  return (
    <article
      className="task"
      style={{ '--task-color': `var(--${task.status})` } as React.CSSProperties}
    >
      {position !== undefined && <span className="task-position">{position}</span>}
      <div className="task-main">
        <p className="task-title">{task.title}</p>
        <div className="task-meta">
          <span className="task-id">{task.id}</span>
          <span className="task-assignee" title={task.assignee}>
            {initials}
          </span>
          <span>{task.assignee}</span>
          {showStatus && <span className="task-status-label">{statusTitle[task.status]}</span>}
        </div>
      </div>
      {children && <div className="task-actions">{children}</div>}
    </article>
  )
}

export default Board
