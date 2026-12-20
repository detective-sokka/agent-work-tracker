import { useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { addTask, fetchTasks, moveTask, statusTitle, type Status, type Task } from './tasks'

const REFRESH_MS = 3000

type View = 'now' | 'history'
type NowTab = 'approval' | 'progress'

function Board() {
  const [tasks, setTasks] = useState<Task[] | null>(null)
  const [loadError, setLoadError] = useState('')
  const [actionError, setActionError] = useState('')
  const [view, setView] = useState<View>('now')
  const [nowTab, setNowTab] = useState<NowTab>('approval')

  // Only the latest request may update the page, so a slow refresh can't undo a newer one.
  const latestLoad = useRef(0)
  const load = useCallback(async () => {
    const current = ++latestLoad.current
    try {
      const next = await fetchTasks()
      if (current !== latestLoad.current) return
      setTasks(next)
      setLoadError('')
    } catch (err) {
      if (current === latestLoad.current) setLoadError((err as Error).message)
    }
  }, [])

  // Agents change tasks too, so keep refreshing while the page is visible.
  useEffect(() => {
    const refresh = () => {
      if (!document.hidden) void load()
    }
    refresh()
    const timer = setInterval(refresh, REFRESH_MS)
    document.addEventListener('visibilitychange', refresh)
    return () => {
      clearInterval(timer)
      document.removeEventListener('visibilitychange', refresh)
    }
  }, [load])

  const run = async (action: () => Promise<unknown>) => {
    setActionError('')
    try {
      await action()
      return true
    } catch (err) {
      setActionError((err as Error).message)
      return false
    } finally {
      await load()
    }
  }

  const setStatus = (id: string, status: Status) => run(() => moveTask(id, status))

  const error = loadError || actionError
  const errorMessage = error && (
    <p className="error" role="alert">
      {error}
    </p>
  )

  if (!tasks) return errorMessage || <p className="empty">Loading tasks…</p>

  const byStatus = (status: Status) => tasks.filter((t) => t.status === status)
  const needsApproval = byStatus('todo')
  const inProgress = byStatus('in-progress')
  // Approved tasks are available for any agent to pick up.
  const approved = byStatus('approved')
  const history = tasks
    .filter((t) => t.status === 'done' || t.status === 'cancelled')
    .sort((a, b) => b.updatedAt - a.updatedAt)

  const views: { id: View; title: string; count: number }[] = [
    { id: 'now', title: 'Now', count: needsApproval.length + inProgress.length + approved.length },
    { id: 'history', title: 'History', count: history.length },
  ]

  const nowTabs: { id: NowTab; title: string; status: Status; count: number }[] = [
    { id: 'approval', title: 'Needs approval', status: 'todo', count: needsApproval.length },
    {
      id: 'progress',
      title: 'In progress',
      status: 'in-progress',
      count: inProgress.length + approved.length,
    },
  ]

  const doneButton = (task: Task) => (
    <button className="btn btn--approve" onClick={() => setStatus(task.id, 'done')}>
      Done
    </button>
  )

  const cancelButton = (task: Task) => (
    <button className="btn btn--cancel" onClick={() => setStatus(task.id, 'cancelled')}>
      Cancel
    </button>
  )

  return (
    <>
      {errorMessage}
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
              <AddTask onAdd={(title) => run(() => addTask(title))} />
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
                  {doneButton(task)}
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
              {approved.map((task) => (
                <TaskRow key={task.id} task={task} showStatus>
                  {doneButton(task)}
                  {cancelButton(task)}
                </TaskRow>
              ))}
              {inProgress.length + approved.length === 0 && (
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

function AddTask({ onAdd }: { onAdd: (title: string) => Promise<boolean> }) {
  const [title, setTitle] = useState('')
  const [saving, setSaving] = useState(false)

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (!title.trim() || saving) return
    setSaving(true)
    if (await onAdd(title)) setTitle('')
    setSaving(false)
  }

  return (
    <form className="add-task" onSubmit={submit}>
      <input
        aria-label="New task"
        placeholder="Add a task…"
        maxLength={200}
        value={title}
        onChange={(e) => setTitle(e.target.value)}
        readOnly={saving}
      />
      <button className="btn" disabled={!title.trim() || saving}>
        Add
      </button>
    </form>
  )
}

function TaskRow({
  task,
  showStatus = false,
  children,
}: {
  task: Task
  showStatus?: boolean
  children?: ReactNode
}) {
  // Once claimed, who is doing the work matters more than who suggested it.
  const agent = task.assignee ?? task.createdBy
  const initials = agent
    ?.split(' ')
    .map((w) => w[0])
    .join('')
    .slice(0, 2)
    .toUpperCase()

  return (
    <article
      className="task"
      style={{ '--task-color': `var(--${task.status})` } as React.CSSProperties}
    >
      <div className="task-main">
        <p className="task-title">{task.title}</p>
        <div className="task-meta">
          <span className="task-id">{task.id}</span>
          {agent && (
            <>
              <span className="task-assignee" title={agent}>
                {initials}
              </span>
              <span>{task.assignee ? agent : `Suggested by ${agent}`}</span>
            </>
          )}
          {showStatus && <span className="task-status-label">{statusTitle[task.status]}</span>}
        </div>
      </div>
      {children && <div className="task-actions">{children}</div>}
    </article>
  )
}

export default Board
