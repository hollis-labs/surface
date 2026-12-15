// A disposable local identity app for the two-browser workspace example.
package main

import (
	"context"
	"encoding/json"
	"fmt"
	"net"
	"net/http"
	"os"
	"sync"
	"testing/fstest"

	_ "github.com/hollis-labs/substrate/modules/config"
	_ "github.com/hollis-labs/substrate/modules/health"
	_ "github.com/hollis-labs/substrate/modules/logging"
	"github.com/hollis-labs/surface/app"
	"github.com/hollis-labs/surface/module"
)

// Only the shared clock crosses the boundary. Each module has a private
// store and events bus. Subscribers get an invalidation, never a desk.
type clock struct {
	sync.Mutex
	phase     int
	listeners map[string]module.Events
}
type journal struct {
	module.Base
	owner  string
	common *clock
}

func (j *journal) Manifest() module.Manifest {
	return module.Manifest{ID: "journal", Title: "Journal", Views: []module.View{
		{ID: "journal", Title: "Field journal", Menu: true, Multi: true, DefaultKey: "index", Render: module.Component("Journal"), Describe: func(_ context.Context, _ module.Host, w module.Window) (module.WindowContext, error) {
			text, _ := w.State["selection"].(string)
			return module.WindowContext{Ref: "journal:" + w.Key, Selection: text, Kind: "document"}, nil
		}},
	}, Store: &module.Store{Migrations: fstest.MapFS{"0001_drafts.sql": {Data: []byte("CREATE TABLE drafts (record TEXT PRIMARY KEY, body TEXT NOT NULL);")}}},
		Commands: []module.Command{{ID: "journal.read", Title: "Read a record", Run: func(ctx context.Context, h module.Host, args map[string]any) (any, error) {
			name, _ := args["record"].(string)
			return h.Desk().Open(ctx, "journal", module.OpenOptions{Key: name, Title: name})
		}}},
	}
}
func (j *journal) Start(_ context.Context, h module.Host) error {
	c := j.common
	c.Lock()
	c.listeners[j.owner] = h.Events()
	c.Unlock()
	h.Handle("GET /clock", http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		u, _ := module.UserOf(r.Context())
		c.Lock()
		phase := c.phase
		c.Unlock()
		w.Header().Set("Content-Type", "application/json")
		w.Header().Set("Cache-Control", "no-store")
		_ = json.NewEncoder(w).Encode(map[string]any{"user": u.Username, "phase": phase})
	}))
	h.Handle("POST /advance", http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		c.Lock()
		c.phase++
		listeners := make([]module.Events, 0, len(c.listeners))
		for _, bus := range c.listeners {
			listeners = append(listeners, bus)
		}
		c.Unlock()
		for _, bus := range listeners {
			bus.Publish("journal.advanced", nil)
		}
		w.WriteHeader(http.StatusNoContent)
	}))
	h.Handle("GET /draft/{key}", http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		var body string
		if err := h.Store().QueryRowContext(r.Context(), "SELECT COALESCE((SELECT body FROM drafts WHERE record=?),'')", r.PathValue("key")).Scan(&body); err != nil {
			http.Error(w, "cannot read draft", 500)
			return
		}
		w.Header().Set("Content-Type", "application/json")
		w.Header().Set("Cache-Control", "no-store")
		_ = json.NewEncoder(w).Encode(body)
	}))
	h.Handle("POST /draft/{key}", http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		var draft struct{ Body string }
		if json.NewDecoder(http.MaxBytesReader(w, r.Body, 4096)).Decode(&draft) != nil {
			http.Error(w, "invalid draft", 400)
			return
		}
		if _, err := h.Store().ExecContext(r.Context(), "INSERT OR REPLACE INTO drafts(record,body)VALUES(?,?)", r.PathValue("key"), draft.Body); err != nil {
			http.Error(w, "cannot save draft", 500)
			return
		}
		h.Events().Publish("journal.saved", r.PathValue("key"))
		w.WriteHeader(http.StatusNoContent)
	}))
	return nil
}
func (j *journal) Stop(context.Context) error {
	j.common.Lock()
	delete(j.common.listeners, j.owner)
	j.common.Unlock()
	return nil
}

func main() {
	if os.Getenv("JOURNALS_PAGE") == "" || os.Getenv("JOURNALS_DATA_DIR") == "" || os.Getenv("SURFACE_AGENT_RUNNER") != "scripted" || os.Getenv("JOURNALS_ADDR") != "" {
		panic("run via the local workspaces example")
	}
	c := &clock{listeners: make(map[string]module.Events)}
	app.Main(app.Config{Name: "journals", Title: "Field journals", Auth: app.AuthIdentity,
		Modules: []string{"journal"}, PersonalAgent: func(module.User) bool { return true }, PersonalModules: func(user module.User, name string) module.Module {
			if name != "journal" {
				return nil
			}
			return &journal{owner: user.ID, common: c}
		},
		SubstrateModules:    []string{"config", "logging", "health", "database", "cli", "auth", "identity", "httphost"},
		SubstrateConfigJSON: `{"database":{"sqlite":{"path":"surface.db"}},"httphost":{"addr":"127.0.0.1:0"},"logging":{"format":"text","level":"warn"},"auth":{"mode":"enforce"},"identity":{"key_file":"identity-signing.key","setup":"http"}}`,
		Assets:              os.DirFS(os.Getenv("JOURNALS_PAGE")), Ready: func(address net.Addr) { fmt.Println("http://" + address.String()) },
	})
}
