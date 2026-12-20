package main

import (
	"encoding/json"
	"errors"
	"log"
	"mime"
	"net/http"
	"os"
	"regexp"
	"slices"
	"strings"
)

// newApp serves the board's page, its JSON API and the agents' MCP endpoint.
func newApp(store *Store, webDir string, allowedHosts []string) http.Handler {
	mux := http.NewServeMux()
	mux.Handle("POST /mcp", mcpHandler(store))
	mux.HandleFunc("GET /api/health", func(w http.ResponseWriter, r *http.Request) {
		respond(w, http.StatusOK, map[string]bool{"ok": true}, nil)
	})
	mux.HandleFunc("GET /api/tasks", func(w http.ResponseWriter, r *http.Request) {
		tasks, err := store.List("")
		respond(w, http.StatusOK, tasks, err)
	})
	mux.HandleFunc("POST /api/tasks", func(w http.ResponseWriter, r *http.Request) {
		var body struct {
			Title string `json:"title"`
		}
		if readJSON(w, r, &body) {
			task, err := store.Add(body.Title, nil)
			respond(w, http.StatusCreated, task, err)
		}
	})
	mux.HandleFunc("PATCH /api/tasks/{id}", func(w http.ResponseWriter, r *http.Request) {
		var body struct {
			Status string `json:"status"`
		}
		if readJSON(w, r, &body) {
			task, err := store.Move(r.PathValue("id"), body.Status)
			respond(w, http.StatusOK, task, err)
		}
	})
	mux.Handle("GET /", staticFiles(webDir))
	return checkHost(allowedHosts, mux)
}

var portSuffix = regexp.MustCompile(`:\d+$`)

// There is no login yet, so refuse unknown host names: otherwise a website could
// point its own domain at this machine and use the API (DNS rebinding).
func checkHost(extraHosts []string, next http.Handler) http.Handler {
	allowed := append([]string{"localhost", "127.0.0.1", "[::1]"}, extraHosts...)
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if !slices.Contains(allowed, strings.ToLower(portSuffix.ReplaceAllString(r.Host, ""))) {
			fail(w, http.StatusForbidden, "Host not allowed")
			return
		}
		next.ServeHTTP(w, r)
	})
}

// readJSON decodes a small JSON object, or answers with an error and returns false.
// Requiring JSON also stops other websites from posting here: browsers must ask
// permission before sending it across sites, and this server never grants it.
func readJSON(w http.ResponseWriter, r *http.Request, into any) bool {
	if mediaType, _, _ := mime.ParseMediaType(r.Header.Get("Content-Type")); mediaType != "application/json" {
		fail(w, http.StatusUnsupportedMediaType, "Send JSON")
		return false
	}
	err := json.NewDecoder(http.MaxBytesReader(w, r.Body, 10_000)).Decode(into)
	var tooLarge *http.MaxBytesError
	switch {
	case errors.As(err, &tooLarge):
		fail(w, http.StatusRequestEntityTooLarge, "Request too large")
	case err != nil:
		fail(w, http.StatusBadRequest, "Invalid JSON")
	}
	return err == nil
}

// respond sends value as JSON, or a store error with its matching status.
func respond(w http.ResponseWriter, status int, value any, err error) {
	switch {
	case errors.Is(err, errNotFound):
		status, value = http.StatusNotFound, errorBody("Task not found")
	case errors.Is(err, errNotAllowed):
		status, value = http.StatusConflict, errorBody("That status change is not allowed")
	case errors.Is(err, errBadTitle):
		status, value = http.StatusBadRequest, errorBody("Title must be 1 to 200 characters")
	case err != nil:
		log.Print(err)
		status, value = http.StatusInternalServerError, errorBody("Server error")
	}
	w.Header().Set("Content-Type", "application/json")
	w.Header().Set("Cache-Control", "no-store")
	w.WriteHeader(status)
	json.NewEncoder(w).Encode(value)
}

func fail(w http.ResponseWriter, status int, message string) {
	respond(w, status, errorBody(message), nil)
}

func errorBody(message string) map[string]string { return map[string]string{"error": message} }

// staticFiles serves the built page. Go's file server refuses paths outside dir.
func staticFiles(dir string) http.Handler {
	files := http.FileServerFS(os.DirFS(dir))
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != "/" && strings.HasSuffix(r.URL.Path, "/") {
			http.NotFound(w, r) // Don't list folders.
			return
		}
		// Built assets have a hash in their name; everything else must be rechecked.
		cache := "no-cache"
		if strings.HasPrefix(r.URL.Path, "/assets/") {
			cache = "max-age=31536000, immutable"
		}
		w.Header().Set("Cache-Control", cache)
		files.ServeHTTP(w, r)
	})
}
