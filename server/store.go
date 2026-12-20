package main

import (
	"crypto/rand"
	"crypto/sha256"
	"database/sql"
	"encoding/base64"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"slices"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"

	_ "modernc.org/sqlite"
)

var (
	errNotFound   = errors.New("task not found")
	errNotAllowed = errors.New("that status change is not allowed")
	errBadTitle   = errors.New("title must be 1 to 200 characters")
)

var statusTitles = map[string]string{
	"todo":        "To do",
	"approved":    "Approved",
	"in-progress": "In progress",
	"done":        "Done",
	"cancelled":   "Cancelled",
}

// Moves a person can make from the page. Agents have their own methods below,
// and none of them may approve or cancel a task.
var humanMoves = map[string][]string{
	"todo":        {"approved", "cancelled"},
	"approved":    {"done", "cancelled"},
	"in-progress": {"done", "todo", "cancelled"},
	"cancelled":   {"todo"},
}

type Task struct {
	ID        string  `json:"id"`
	Title     string  `json:"title"`
	CreatedBy *string `json:"createdBy"` // The agent that suggested it; null if added from the page.
	Assignee  *string `json:"assignee"`  // The agent that claimed it.
	Status    string  `json:"status"`
	UpdatedAt int64   `json:"updatedAt"`
}

type Agent struct {
	Name      string
	CreatedAt int64
}

type Store struct{ db *sql.DB }

const schema = `
CREATE TABLE IF NOT EXISTS tasks (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  title TEXT NOT NULL,
  assignee TEXT,
  status TEXT NOT NULL DEFAULT 'todo'
    CHECK (status IN ('todo', 'approved', 'in-progress', 'done', 'cancelled')),
  updated_at INTEGER NOT NULL
) STRICT;
CREATE TABLE IF NOT EXISTS agents (
  name TEXT PRIMARY KEY COLLATE NOCASE,
  token_hash TEXT NOT NULL UNIQUE,
  created_at INTEGER NOT NULL
) STRICT;`

const taskColumns = "id, title, created_by, assignee, status, updated_at"

func OpenStore(path string) (*Store, error) {
	if path != ":memory:" {
		if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
			return nil, err
		}
	}
	db, err := sql.Open("sqlite", path+"?_pragma=busy_timeout(5000)&_pragma=journal_mode(WAL)")
	if err != nil {
		return nil, err
	}
	// One connection: SQLite writes one at a time anyway, and :memory: needs it.
	db.SetMaxOpenConns(1)
	if _, err := db.Exec(schema); err != nil {
		return nil, err
	}
	// Databases made before agents existed have no created_by column.
	var upgraded bool
	err = db.QueryRow(`SELECT count(*) FROM pragma_table_info('tasks') WHERE name = 'created_by'`).Scan(&upgraded)
	if err == nil && !upgraded {
		_, err = db.Exec(`ALTER TABLE tasks ADD COLUMN created_by TEXT`)
	}
	return &Store{db}, err
}

func (s *Store) Close() error { return s.db.Close() }

// List returns the tasks with this status, or all of them if status is "".
func (s *Store) List(status string) ([]Task, error) {
	rows, err := s.db.Query(`SELECT `+taskColumns+` FROM tasks WHERE ?1 = '' OR status = ?1 ORDER BY id`, status)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	tasks := []Task{}
	for rows.Next() {
		task, err := scanTask(rows)
		if err != nil {
			return nil, err
		}
		tasks = append(tasks, task)
	}
	return tasks, rows.Err()
}

func (s *Store) Get(id string) (Task, error) {
	task, err := scanTask(s.db.QueryRow(`SELECT `+taskColumns+` FROM tasks WHERE id = ?`, rowID(id)))
	if errors.Is(err, sql.ErrNoRows) {
		return task, errNotFound
	}
	return task, err
}

// Add creates a task as To do. createdBy is the suggesting agent, or nil.
func (s *Store) Add(title string, createdBy *string) (Task, error) {
	title = strings.TrimSpace(title)
	if title == "" || utf8.RuneCountInString(title) > 200 {
		return Task{}, errBadTitle
	}
	return scanTask(s.db.QueryRow(`INSERT INTO tasks (title, created_by, updated_at) VALUES (?, ?, ?)
		RETURNING `+taskColumns, title, createdBy, now()))
}

// Move is a person's status change from the page. Back to To do clears the assignee.
func (s *Store) Move(id, status string) (Task, error) {
	task, err := s.Get(id)
	if err != nil {
		return task, err
	}
	if !slices.Contains(humanMoves[task.Status], status) {
		return task, errNotAllowed
	}
	return s.update(id, `UPDATE tasks SET status = ?1, updated_at = ?2,
		assignee = CASE ?1 WHEN 'todo' THEN NULL ELSE assignee END
		WHERE id = ?3 AND status = ?4`, status, now(), rowID(id), task.Status)
}

func (s *Store) Claim(id, agent string) (Task, error) {
	return s.update(id, `UPDATE tasks SET status = 'in-progress', assignee = ?, updated_at = ?
		WHERE id = ? AND status = 'approved'`, agent, now(), rowID(id))
}

func (s *Store) Finish(id, agent string) (Task, error) {
	return s.update(id, `UPDATE tasks SET status = 'done', updated_at = ?
		WHERE id = ? AND status = 'in-progress' AND assignee = ?`, now(), rowID(id), agent)
}

// Release puts a task back to Approved, not To do: it was already approved, so
// another agent may take it.
func (s *Store) Release(id, agent string) (Task, error) {
	return s.update(id, `UPDATE tasks SET status = 'approved', assignee = NULL, updated_at = ?
		WHERE id = ? AND status = 'in-progress' AND assignee = ?`, now(), rowID(id), agent)
}

// update runs a status change whose WHERE clause checks it is allowed, so the check
// and the change happen together. If no row changes, it says why.
func (s *Store) update(id, query string, args ...any) (Task, error) {
	task, err := scanTask(s.db.QueryRow(query+` RETURNING `+taskColumns, args...))
	if errors.Is(err, sql.ErrNoRows) {
		if _, err := s.Get(id); err != nil {
			return task, err
		}
		return task, errNotAllowed
	}
	return task, err
}

// AddAgent returns the new agent's token, which can't be read back later.
func (s *Store) AddAgent(name string) (string, error) {
	secret := make([]byte, 32)
	rand.Read(secret)
	token := "tb_" + base64.RawURLEncoding.EncodeToString(secret)
	result, err := s.db.Exec(`INSERT INTO agents (name, token_hash, created_at) VALUES (?, ?, ?)
		ON CONFLICT DO NOTHING`, name, hashToken(token), now())
	if err != nil {
		return "", err
	}
	if added, _ := result.RowsAffected(); added == 0 {
		return "", fmt.Errorf("there is already an agent called %s; remove it first to get a new token", name)
	}
	return token, nil
}

func (s *Store) Agents() ([]Agent, error) {
	rows, err := s.db.Query(`SELECT name, created_at FROM agents ORDER BY name`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var agents []Agent
	for rows.Next() {
		var a Agent
		if err := rows.Scan(&a.Name, &a.CreatedAt); err != nil {
			return nil, err
		}
		agents = append(agents, a)
	}
	return agents, rows.Err()
}

func (s *Store) RemoveAgent(name string) (bool, error) {
	result, err := s.db.Exec(`DELETE FROM agents WHERE name = ?`, name)
	if err != nil {
		return false, err
	}
	removed, err := result.RowsAffected()
	return removed > 0, err
}

// AgentForToken returns the agent's name, or "" if no agent has this token.
func (s *Store) AgentForToken(token string) (string, error) {
	var name string
	err := s.db.QueryRow(`SELECT name FROM agents WHERE token_hash = ?`, hashToken(token)).Scan(&name)
	if errors.Is(err, sql.ErrNoRows) {
		return "", nil
	}
	return name, err
}

func scanTask(row interface{ Scan(...any) error }) (Task, error) {
	var t Task
	var id int64
	err := row.Scan(&id, &t.Title, &t.CreatedBy, &t.Assignee, &t.Status, &t.UpdatedAt)
	t.ID = "TB-" + strconv.FormatInt(id, 10)
	return t, err
}

// rowID turns "TB-12" into 12. Anything else becomes 0, which matches no task.
func rowID(id string) int64 {
	n, _ := strconv.ParseInt(strings.TrimPrefix(id, "TB-"), 10, 64)
	return n
}

// Tokens are long and random, so a plain hash is enough to store them safely.
func hashToken(token string) string { return fmt.Sprintf("%x", sha256.Sum256([]byte(token))) }

func now() int64 { return time.Now().UnixMilli() }
