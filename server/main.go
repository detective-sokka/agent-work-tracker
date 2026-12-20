// The task board's server. Run it with no arguments to serve the board, or
// with "agents add <name> | list | remove <name>" to manage agent tokens.
package main

import (
	"cmp"
	"context"
	"errors"
	"fmt"
	"log"
	"net"
	"net/http"
	"os"
	"os/signal"
	"strings"
	"syscall"
	"time"
	"unicode/utf8"
)

const usage = "usage: taskboard [agents add <name> | agents list | agents remove <name>]"

// Defaults for settings that aren't set in the environment.
const (
	defaultDBPath = "data/taskboard.db"
	// Local only by default. Docker sets 0.0.0.0 and limits access when publishing the port.
	defaultHost   = "127.0.0.1"
	defaultPort   = "3000"
	defaultWebDir = "../web/dist"
)

const maxAgentNameLen = 50

func main() {
	store, err := OpenStore(cmp.Or(os.Getenv("DB_PATH"), defaultDBPath))
	if err == nil {
		switch {
		case len(os.Args) == 1:
			err = serve(store)
		case os.Args[1] == "agents":
			err = manageAgents(store, os.Args[2:])
		default:
			err = errors.New(usage)
		}
		store.Close()
	}
	if err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
}

func serve(store *Store) error {
	var hosts []string
	for host := range strings.SplitSeq(os.Getenv("ALLOWED_HOSTS"), ",") {
		if host = strings.ToLower(strings.TrimSpace(host)); host != "" {
			hosts = append(hosts, host)
		}
	}
	port := cmp.Or(os.Getenv("PORT"), defaultPort)
	server := &http.Server{
		Addr:    net.JoinHostPort(cmp.Or(os.Getenv("HOST"), defaultHost), port),
		Handler: newApp(store, cmp.Or(os.Getenv("WEB_DIR"), defaultWebDir), hosts),
	}

	stop, cancel := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer cancel()
	failed := make(chan error, 1)
	go func() { failed <- server.ListenAndServe() }()
	log.Printf("Task board on http://localhost:%s", port)
	select {
	case err := <-failed:
		return err
	case <-stop.Done():
		return server.Shutdown(context.Background())
	}
}

func manageAgents(store *Store, args []string) error {
	command, name := "", ""
	if len(args) > 0 {
		command, name = args[0], strings.TrimSpace(strings.Join(args[1:], " "))
	}
	switch {
	case command == "add" && name != "":
		if utf8.RuneCountInString(name) > maxAgentNameLen {
			return fmt.Errorf("use a name of %d characters or fewer", maxAgentNameLen)
		}
		token, err := store.AddAgent(name)
		if err != nil {
			return err
		}
		fmt.Printf("Token for %s (shown only once, keep it secret):\n%s\n", name, token)
	case command == "list":
		agents, err := store.Agents()
		if err != nil {
			return err
		}
		for _, a := range agents {
			fmt.Printf("%s  (added %s)\n", a.Name, time.UnixMilli(a.CreatedAt).UTC().Format(time.RFC3339))
		}
		if len(agents) == 0 {
			fmt.Println("No agents yet.")
		}
	case command == "remove" && name != "":
		removed, err := store.RemoveAgent(name)
		if err != nil {
			return err
		}
		if !removed {
			return fmt.Errorf("there is no agent called %s", name)
		}
		fmt.Printf("Removed %s. Its token no longer works.\n", name)
	default:
		return errors.New(usage)
	}
	return nil
}
