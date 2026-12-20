import { useState } from 'react'
import {
  DndContext,
  DragOverlay,
  PointerSensor,
  TouchSensor,
  useDraggable,
  useDroppable,
  useSensor,
  useSensors,
  type DragEndEvent,
  type DragStartEvent,
} from '@dnd-kit/core'
import { columns, sampleTasks, type Status, type Task } from './tasks'

function Board() {
  const [tasks, setTasks] = useState<Task[]>(sampleTasks)
  const [activeTask, setActiveTask] = useState<Task | null>(null)

  // Small movement threshold so clicks don't start a drag; on touch, press-and-hold
  // so the columns can still be scrolled with a swipe.
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 200, tolerance: 8 } }),
  )

  const handleDragStart = ({ active }: DragStartEvent) => {
    setActiveTask(tasks.find((t) => t.id === active.id) ?? null)
  }

  const handleDragEnd = ({ active, over }: DragEndEvent) => {
    setActiveTask(null)
    if (!over) return
    const status = over.id as Status
    setTasks((prev) => prev.map((t) => (t.id === active.id ? { ...t, status } : t)))
  }

  return (
    <DndContext
      sensors={sensors}
      onDragStart={handleDragStart}
      onDragEnd={handleDragEnd}
      onDragCancel={() => setActiveTask(null)}
    >
      <div className="board">
        {columns.map((col) => (
          <Column
            key={col.status}
            status={col.status}
            title={col.title}
            tasks={tasks.filter((t) => t.status === col.status)}
          />
        ))}
      </div>
      <DragOverlay>{activeTask && <TaskCard task={activeTask} overlay />}</DragOverlay>
    </DndContext>
  )
}

function Column({ status, title, tasks }: { status: Status; title: string; tasks: Task[] }) {
  const { setNodeRef, isOver } = useDroppable({ id: status })

  return (
    <section
      ref={setNodeRef}
      className={`column${isOver ? ' column--over' : ''}`}
      style={{ '--col-color': `var(--${status})` } as React.CSSProperties}
    >
      <header className="column-header">
        <span className="column-dot" />
        <h2>{title}</h2>
        <span className="column-count">{tasks.length}</span>
      </header>
      <div className="column-cards">
        {tasks.map((task) => (
          <DraggableCard key={task.id} task={task} />
        ))}
        {tasks.length === 0 && <p className="column-empty">No tasks</p>}
      </div>
    </section>
  )
}

function DraggableCard({ task }: { task: Task }) {
  const { setNodeRef, attributes, listeners, isDragging } = useDraggable({ id: task.id })

  return (
    <div
      ref={setNodeRef}
      {...attributes}
      {...listeners}
      className={isDragging ? 'card-slot card-slot--dragging' : 'card-slot'}
    >
      <TaskCard task={task} />
    </div>
  )
}

function TaskCard({ task, overlay = false }: { task: Task; overlay?: boolean }) {
  const initials = task.assignee
    .split(' ')
    .map((w) => w[0])
    .join('')
    .slice(0, 2)
    .toUpperCase()

  return (
    <article
      className={overlay ? 'card card--overlay' : 'card'}
      style={{ '--col-color': `var(--${task.status})` } as React.CSSProperties}
    >
      <p className="card-title">{task.title}</p>
      <footer className="card-footer">
        <span className="card-id">{task.id}</span>
        <span className="card-assignee" title={task.assignee}>
          {initials}
        </span>
      </footer>
    </article>
  )
}

export default Board
