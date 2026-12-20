package main

import (
	"context"
	"database/sql"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"strings"
	"sync"
	"testing"

	"github.com/modelcontextprotocol/go-sdk/mcp"
)

// withToken adds an agent's token to every request.
type withToken string

func (token withToken) RoundTrip(r *http.Request) (*http.Response, error) {
	r = r.Clone(r.Context())
	r.Header.Set("Authorization", "Bearer "+string(token))
	return http.DefaultTransport.RoundTrip(r)
}

type agentClient struct {
	t       *testing.T
	session *mcp.ClientSession
}

// connect adds an agent to the store and connects it to the board over MCP.
func connect(t *testing.T, store *Store, server *httptest.Server, name string) agentClient {
	token, err := store.AddAgent(name)
	if err != nil {
		t.Fatal(err)
	}
	client := mcp.NewClient(&mcp.Implementation{Name: "test", Version: "1.0.0"}, nil)
	session, err := client.Connect(context.Background(), &mcp.StreamableClientTransport{
		Endpoint:   server.URL + "/mcp",
		HTTPClient: &http.Client{Transport: withToken(token)},
	}, nil)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { session.Close() })
	return agentClient{t, session}
}

// call runs a tool and returns its task (if it succeeded) and its message.
func (a agentClient) call(tool string, args map[string]any) (task Task, message string, failed bool) {
	res, err := a.session.CallTool(context.Background(), &mcp.CallToolParams{Name: tool, Arguments: args})
	if err != nil {
		a.t.Fatal(err)
	}
	message = res.Content[0].(*mcp.TextContent).Text
	if !res.IsError {
		json.Unmarshal([]byte(message), &task)
	}
	return task, message, res.IsError
}

func approvedTask(t *testing.T, store *Store, title string) string {
	task, _ := store.Add(title, nil)
	if _, err := store.Move(task.ID, "approved"); err != nil {
		t.Fatal(err)
	}
	return task.ID
}

func TestAgentTakesTaskFromSuggestionToDone(t *testing.T) {
	store, server := newBoard(t)
	agent := connect(t, store, server, "Worker")
	tools, _ := agent.session.ListTools(context.Background(), nil)
	for _, tool := range tools.Tools {
		if strings.Contains(tool.Name, "approve") || strings.Contains(tool.Name, "cancel") {
			t.Errorf("agents must not have %s", tool.Name)
		}
	}

	task, _, _ := agent.call("add_task", map[string]any{"title": "Write docs"})
	if task.Status != "todo" || *task.CreatedBy != "Worker" {
		t.Fatalf("added %+v", task)
	}
	if _, _, failed := agent.call("claim_task", map[string]any{"id": task.ID}); !failed {
		t.Fatal("claimed before approval")
	}
	store.Move(task.ID, "approved")
	if claimed, _, _ := agent.call("claim_task", map[string]any{"id": task.ID}); *claimed.Assignee != "Worker" {
		t.Fatalf("claimed %+v", claimed)
	}
	if done, _, _ := agent.call("finish_task", map[string]any{"id": task.ID}); done.Status != "done" {
		t.Fatalf("finished %+v", done)
	}
}

func TestAgentsCannotTakeOrFinishEachOthersTasks(t *testing.T) {
	store, server := newBoard(t)
	a, b := connect(t, store, server, "A"), connect(t, store, server, "B")
	id := approvedTask(t, store, "Shared")
	args := map[string]any{"id": id}

	// Both claim at once; exactly one may win.
	var wg sync.WaitGroup
	var aFailed, bFailed bool
	wg.Go(func() { _, _, aFailed = a.call("claim_task", args) })
	wg.Go(func() { _, _, bFailed = b.call("claim_task", args) })
	wg.Wait()
	if aFailed == bFailed {
		t.Fatalf("a failed: %v, b failed: %v", aFailed, bFailed)
	}
	winner, loser := a, b
	if aFailed {
		winner, loser = b, a
	}
	for _, tool := range []string{"finish_task", "release_task"} {
		if _, _, failed := loser.call(tool, args); !failed {
			t.Errorf("loser could %s", tool)
		}
	}
	if released, _, _ := winner.call("release_task", args); released.Assignee != nil || released.Status != "approved" {
		t.Errorf("released %+v", released)
	}
	if claimed, _, _ := loser.call("claim_task", args); claimed.Status != "in-progress" {
		t.Errorf("claimed %+v", claimed)
	}
}

func TestStoppedTaskCannotBeFinished(t *testing.T) {
	store, server := newBoard(t)
	agent := connect(t, store, server, "Stopped")
	id := approvedTask(t, store, "Stop me")
	args := map[string]any{"id": id}
	agent.call("claim_task", args)
	store.Move(id, "todo")
	if task, _, _ := agent.call("get_task", args); task.Assignee != nil {
		t.Errorf("still assigned: %+v", task)
	}
	if _, message, failed := agent.call("finish_task", args); !failed || !strings.Contains(message, "is now: To do") {
		t.Errorf("finish gave %q", message)
	}
}

func TestNeedsValidTokenAndRemovingAnAgentStopsItAtOnce(t *testing.T) {
	store, server := newBoard(t)
	for _, auth := range []string{"", "Bearer wrong"} {
		if status, _ := send(t, server, "POST", "/mcp", "{}", "Authorization", auth); status != 401 {
			t.Errorf("auth %q: got %d", auth, status)
		}
	}

	agent := connect(t, store, server, "Removed")
	if _, err := store.AddAgent("removed"); err == nil {
		t.Error("names must be unique, ignoring case")
	}
	if _, _, failed := agent.call("list_tasks", nil); failed {
		t.Fatal("list failed")
	}
	store.RemoveAgent("Removed")
	if _, err := agent.session.CallTool(context.Background(), &mcp.CallToolParams{Name: "list_tasks"}); err == nil {
		t.Error("removed agent can still call tools")
	}
}

func TestListFiltersByStatus(t *testing.T) {
	store, server := newBoard(t)
	agent := connect(t, store, server, "Lister")
	store.Add("Waiting", nil)
	approvedTask(t, store, "Ready")
	_, message, _ := agent.call("list_tasks", map[string]any{"status": "approved"})
	var tasks []Task
	json.Unmarshal([]byte(message), &tasks)
	if len(tasks) != 1 || tasks[0].Title != "Ready" {
		t.Errorf("got %s", message)
	}
	if _, _, failed := agent.call("list_tasks", map[string]any{"status": "nonsense"}); !failed {
		t.Error("unknown status accepted")
	}
}

func TestUpgradesDatabaseMadeBeforeAgentsExisted(t *testing.T) {
	path := filepath.Join(t.TempDir(), "old.db")
	old, _ := sql.Open("sqlite", path)
	_, err := old.Exec(`
		CREATE TABLE tasks (id INTEGER PRIMARY KEY AUTOINCREMENT, title TEXT NOT NULL, assignee TEXT,
			status TEXT NOT NULL DEFAULT 'todo', updated_at INTEGER NOT NULL) STRICT;
		INSERT INTO tasks (title, updated_at) VALUES ('Old task', 1);`)
	old.Close()
	if err != nil {
		t.Fatal(err)
	}
	for range 2 {
		store, err := OpenStore(path)
		if err != nil {
			t.Fatal(err)
		}
		tasks, _ := store.List("")
		if len(tasks) != 1 || tasks[0].Title != "Old task" || tasks[0].CreatedBy != nil {
			t.Errorf("got %+v", tasks)
		}
		store.Close()
	}
}
