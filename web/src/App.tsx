import { useState } from 'react'
import Board from './Board'

type Theme = 'light' | 'dark'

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
        <h1>Task Board</h1>
        <button className="theme-toggle" onClick={toggleTheme}>
          {theme === 'dark' ? '☀︎ Light' : '☾ Dark'}
        </button>
      </header>
      <Board />
    </main>
  )
}

export default App
