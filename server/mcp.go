package main

import (
	"context"
	"errors"
	"fmt"
	"net/http"
	"regexp"

	"github.com/modelcontextprotocol/go-sdk/mcp"
)

const instructions = `This is a task board shared by one person and their agents.
Only the person can approve tasks. Suggest work with add_task, then wait: never start a task that isn't approved.
To work: list_tasks with status "approved", claim_task, do the work, then finish_task.
If you can't complete a claimed task, use release_task so another agent can take it.
The person can stop or cancel a task at any time. During long work, call get_task now and then, and stop if it is no longer in progress and assigned to you.`

var bearer = regexp.MustCompile(`(?i)^Bearer (\S+)$`)

// mcpHandler serves agents. Each agent has its own token, and its tools act as that agent.
func mcpHandler(store *Store) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		agent := ""
		if match := bearer.FindStringSubmatch(r.Header.Get("Authorization")); match != nil {
			var err error
			if agent, err = store.AgentForToken(match[1]); err != nil {
				respond(w, 0, nil, err)
				return
			}
		}
		if agent == "" {
			w.Header().Set("WWW-Authenticate", "Bearer")
			fail(w, http.StatusUnauthorized, "A valid agent token is required")
			return
		}
		server := newMCPServer(store, agent)
		mcp.NewStreamableHTTPHandler(func(*http.Request) *mcp.Server { return server },
			&mcp.StreamableHTTPOptions{Stateless: true, JSONResponse: true, MaxRequestBodyBytes: 100_000},
		).ServeHTTP(w, r)
	})
}

type idInput struct {
	ID string `json:"id" jsonschema:"Task ID, such as TB-12"`
}

type statusInput struct {
	Status string `json:"status,omitempty" jsonschema:"Only tasks with this status: todo, approved, in-progress, done or cancelled"`
}

type titleInput struct {
	Title string `json:"title" jsonschema:"Up to 200 characters"`
}

// There are no tools to approve or cancel: only the person can do that.
func newMCPServer(store *Store, agent string) *mcp.Server {
	server := mcp.NewServer(&mcp.Implementation{Name: "taskboard", Version: "1.0.0"},
		&mcp.ServerOptions{Instructions: instructions})
	readOnly := &mcp.ToolAnnotations{ReadOnlyHint: true}

	mcp.AddTool(server, &mcp.Tool{Name: "list_tasks", Description: fmt.Sprintf("List tasks on the board. You are %q.", agent), Annotations: readOnly},
		func(_ context.Context, _ *mcp.CallToolRequest, in statusInput) (*mcp.CallToolResult, any, error) {
			if _, known := statusTitles[in.Status]; in.Status != "" && !known {
				return nil, nil, fmt.Errorf("Unknown status %q.", in.Status)
			}
			tasks, err := store.List(in.Status)
			return nil, tasks, err
		})

	mcp.AddTool(server, &mcp.Tool{Name: "get_task", Description: "Get one task, for example to check that it has not been stopped or cancelled.", Annotations: readOnly},
		func(_ context.Context, _ *mcp.CallToolRequest, in idInput) (*mcp.CallToolResult, any, error) {
			task, err := store.Get(in.ID)
			return nil, task, explain(store, in.ID, "", err)
		})

	mcp.AddTool(server, &mcp.Tool{Name: "add_task", Description: "Suggest a task. It waits for the person to approve it; do not start it yet."},
		func(_ context.Context, _ *mcp.CallToolRequest, in titleInput) (*mcp.CallToolResult, any, error) {
			task, err := store.Add(in.Title, &agent)
			return nil, task, err
		})

	// Tools that move one of the agent's tasks. rule explains a refusal.
	addMove := func(name, description, rule string, move func(id, agent string) (Task, error)) {
		mcp.AddTool(server, &mcp.Tool{Name: name, Description: description},
			func(_ context.Context, _ *mcp.CallToolRequest, in idInput) (*mcp.CallToolResult, any, error) {
				task, err := move(in.ID, agent)
				return nil, task, explain(store, in.ID, rule, err)
			})
	}
	addMove("claim_task", "Claim an approved task before working on it. Only one agent can claim a task.",
		"Only approved tasks can be claimed.", store.Claim)
	addMove("finish_task", "Mark a task you claimed as done, once the work is complete.",
		"You can only finish a task you have in progress.", store.Finish)
	addMove("release_task", "Give up a task you claimed but can't complete, so another agent can take it.",
		"You can only release a task you have in progress.", store.Release)

	return server
}

// explain turns a store error into a message that tells the agent where the task stands.
func explain(store *Store, id, rule string, err error) error {
	if errors.Is(err, errNotFound) {
		return fmt.Errorf("There is no task %s.", id)
	}
	if !errors.Is(err, errNotAllowed) {
		return err
	}
	task, err := store.Get(id)
	if err != nil {
		return err
	}
	who := ""
	if task.Assignee != nil {
		who = ", assigned to " + *task.Assignee
	}
	return fmt.Errorf("%s %s is now: %s%s.", rule, id, statusTitles[task.Status], who)
}
