import { useState } from 'react'

type Theme = 'light' | 'dark'

const buckets = [
  { name: 'Pending', color: 'var(--pending)' },
  { name: 'Approved', color: 'var(--approved)' },
  { name: 'In progress', color: 'var(--in-progress)' },
  { name: 'Done', color: 'var(--done)' },
]

function App() {
  const [theme, setTheme] = useState<Theme>(
    document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light',
  )

  const toggleTheme = () => {
    const next = theme === 'dark' ? 'light' : 'dark'
    document.documentElement.dataset.theme = next
    try {
      localStorage.setItem('theme', next)
    } catch {
      // Storage unavailable (e.g. private mode); the toggle still works for this visit.
    }
    setTheme(next)
  }

  return (
    <main className="app">
      <header className="app-header">
        <h1>
          Vibe <span>Taskboard</span>
        </h1>
        <button className="theme-toggle" onClick={toggleTheme}>
          {theme === 'dark' ? '☀︎ Light' : '☾ Dark'}
        </button>
      </header>
      <p className="muted">Hello, world! The board for you and your agents starts here.</p>
      <div className="buckets">
        {buckets.map((b) => (
          <span
            key={b.name}
            className="bucket-chip"
            style={{ '--chip-color': b.color } as React.CSSProperties}
          >
            {b.name}
          </span>
        ))}
      </div>
    </main>
  )
}

export default App
