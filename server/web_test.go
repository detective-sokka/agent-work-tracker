package main

import (
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

// newBoard starts a board with an empty in-memory database and a one-file page.
func newBoard(t *testing.T) (*Store, *httptest.Server) {
	store, err := OpenStore(":memory:")
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { store.Close() })
	dir := t.TempDir()
	os.WriteFile(filepath.Join(dir, "secret.txt"), []byte("secret"), 0o644)
	os.Mkdir(filepath.Join(dir, "web"), 0o755)
	os.WriteFile(filepath.Join(dir, "web", "index.html"), []byte("<h1>Board</h1>"), 0o644)
	os.Mkdir(filepath.Join(dir, "web", "assets"), 0o755)
	os.WriteFile(filepath.Join(dir, "web", "assets", "secret.js"), nil, 0o644)
	server := httptest.NewServer(newApp(store, filepath.Join(dir, "web"), nil))
	t.Cleanup(server.Close)
	return store, server
}

// send makes a request with a JSON body and returns the status and response body.
func send(t *testing.T, server *httptest.Server, method, path, body string, headers ...string) (int, string) {
	req, _ := http.NewRequest(method, server.URL+path, strings.NewReader(body))
	req.Header.Set("Content-Type", "application/json")
	for i := 0; i < len(headers); i += 2 {
		req.Header.Set(headers[i], headers[i+1])
	}
	if host := req.Header.Get("Host"); host != "" {
		req.Host = host // Go sends req.Host, not a Host header.
	}
	res, err := server.Client().Do(req)
	if err != nil {
		t.Fatal(err)
	}
	defer res.Body.Close()
	text, _ := io.ReadAll(res.Body)
	return res.StatusCode, string(text)
}

func addTask(t *testing.T, server *httptest.Server) string {
	_, body := send(t, server, "POST", "/api/tasks", `{"title": "A task"}`)
	var task Task
	json.Unmarshal([]byte(body), &task)
	return task.ID
}

func TestNewTasksStartAsTodo(t *testing.T) {
	_, server := newBoard(t)
	status, body := send(t, server, "POST", "/api/tasks", `{"title": "  Write docs ", "status": "approved"}`)
	var task Task
	json.Unmarshal([]byte(body), &task)
	if status != 201 || task.Title != "Write docs" || task.Status != "todo" {
		t.Fatalf("got %d %s", status, body)
	}
	if _, list := send(t, server, "GET", "/api/tasks", ""); !strings.Contains(list, task.ID) {
		t.Fatalf("task missing from list: %s", list)
	}
}

func TestRejectsBadInput(t *testing.T) {
	_, server := newBoard(t)
	for _, c := range []struct {
		method, path, body string
		want               int
	}{
		{"POST", "/api/tasks", `{"title": " "}`, 400},
		{"POST", "/api/tasks", `{"title": 5}`, 400},
		{"POST", "/api/tasks", `{"title": "` + strings.Repeat("x", 201) + `"}`, 400},
		{"POST", "/api/tasks", `{"title": "` + strings.Repeat("x", 20_000) + `"}`, 413},
		{"POST", "/api/tasks", `[]`, 400},
		{"PATCH", "/api/tasks/TB-999", `{"status": "approved"}`, 404},
	} {
		if got, body := send(t, server, c.method, c.path, c.body); got != c.want {
			t.Errorf("%s %.40s: got %d %s, want %d", c.method, c.body, got, body, c.want)
		}
	}
}

func TestOnlyAllowsThePagesMoves(t *testing.T) {
	_, server := newBoard(t)
	id := addTask(t, server)
	for _, c := range []struct {
		status string
		want   int
	}{
		{"done", 409}, {"nonsense", 409}, {"approved", 200}, {"in-progress", 409},
		{"cancelled", 200}, {"approved", 409}, {"todo", 200},
	} {
		if got, _ := send(t, server, "PATCH", "/api/tasks/"+id, `{"status": "`+c.status+`"}`); got != c.want {
			t.Errorf("move to %s: got %d, want %d", c.status, got, c.want)
		}
	}
}

func TestPersonCanMarkApprovedAndInProgressTasksDone(t *testing.T) {
	store, server := newBoard(t)
	for _, claimed := range []bool{false, true} {
		id := addTask(t, server)
		send(t, server, "PATCH", "/api/tasks/"+id, `{"status": "approved"}`)
		if claimed {
			store.Claim(id, "Helper")
		}
		if status, body := send(t, server, "PATCH", "/api/tasks/"+id, `{"status": "done"}`); status != 200 || !strings.Contains(body, `"status":"done"`) {
			t.Errorf("claimed=%v: got %d %s", claimed, status, body)
		}
	}
}

func TestBlocksOtherWebsites(t *testing.T) {
	_, server := newBoard(t)
	if status, _ := send(t, server, "GET", "/api/tasks", "", "Host", "evil.example"); status != 403 {
		t.Errorf("unknown host: got %d", status)
	}
	if status, _ := send(t, server, "POST", "/api/tasks", `{"title": "x"}`, "Content-Type", "text/plain"); status != 415 {
		t.Errorf("plain text: got %d", status)
	}
}

func TestServesThePageButNothingOutsideItsFolder(t *testing.T) {
	_, server := newBoard(t)
	if _, body := send(t, server, "GET", "/", ""); body != "<h1>Board</h1>" {
		t.Errorf("page: got %q", body)
	}
	for _, path := range []string{"/../secret.txt", "/..%2fsecret.txt", "/secret.txt", "/assets/"} {
		if status, body := send(t, server, "GET", path, ""); status != 404 || strings.Contains(body, "secret") {
			t.Errorf("%s: got %d %q", path, status, body)
		}
	}
}
