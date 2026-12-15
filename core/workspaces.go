package core

import (
	"context"
	"crypto/sha256"
	"errors"
	"fmt"
	"net/http"
	"path/filepath"
	"sync"

	"github.com/hollis-labs/surface/core/internal/api"
	"github.com/hollis-labs/surface/module"
)

// Workspaces hosts one long-lived kernel per signed-in person. A kernel owns
// its desk, events, command bindings, databases, modules and agent services.
// Sharing data is a deliberate decision by the module factory, never an
// automatic consequence of two people using the same host.
type Workspaces struct {
	ctx     context.Context
	opts    Options
	factory func(accountID, moduleID string) module.Module
	page    http.Handler

	mu   sync.Mutex
	open map[string]workspace
}

type workspace struct {
	app     *App
	handler http.Handler
}

// NewWorkspaces requires a host lifetime and an explicit module list. Mount
// behind the identity gate only. There is no anonymous or operator workspace.
func NewWorkspaces(ctx context.Context, o Options, factory func(accountID, moduleID string) module.Module) (*Workspaces, error) {
	if o.DB != nil || o.Keys != nil || o.Telemetry != nil || o.DataDir == "" || o.Modules == nil || factory == nil {
		return nil, errors.New("personal workspaces require a data directory, explicit modules, a module factory and no shared database, keys or telemetry controller")
	}
	return &Workspaces{ctx: ctx, opts: o, factory: factory, page: api.PublicPage(o.Assets), open: map[string]workspace{}}, nil
}

func (p *Workspaces) forUser(id string) (http.Handler, error) {
	p.mu.Lock()
	defer p.mu.Unlock()
	if p.open == nil || p.ctx.Err() != nil {
		return nil, errors.New("workspace host is stopping")
	}
	if ws, ok := p.open[id]; ok {
		return ws.handler, nil
	}
	o := p.opts
	// Substrate's immutable subject is the only selector. Never accept a
	// caller-supplied path, mutable username, role or window ID.
	o.DataDir = filepath.Join(o.DataDir, "workspaces", fmt.Sprintf("%x", sha256.Sum256([]byte(id))))
	a, err := newApp(p.ctx, o, func(name string) module.Module { return p.factory(id, name) })
	if err != nil {
		return nil, err
	}
	if err = a.Start(p.ctx); err != nil {
		_ = a.Stop(context.Background())
		return nil, err
	}
	h := a.Handler()
	p.open[id] = workspace{app: a, handler: h}
	return h, nil
}

// Handler serves signed-in desk requests and the public sign-in shell.
func (p *Workspaces) Handler() http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		u, ok := module.UserOf(r.Context())
		if !ok {
			p.page.ServeHTTP(w, r)
			return
		}
		if !u.Person() || u.ID == "" {
			http.Error(w, "a personal workspace requires a signed-in person", http.StatusForbidden)
			return
		}
		h, err := p.forUser(u.ID)
		if err != nil {
			if p.opts.Log != nil {
				p.opts.Log.Error("opening workspace", "err", err)
			}
			http.Error(w, "workspace unavailable", http.StatusServiceUnavailable)
			return
		}
		h.ServeHTTP(w, r)
	})
}

// PublicRoute and ServeScopedChat deliberately deny exceptions that lack
// a verified personal workspace. Never choose a default account.
func (*Workspaces) PublicRoute(*http.Request) bool                                  { return false }
func (*Workspaces) ServeScopedChat(http.ResponseWriter, *http.Request, string) bool { return false }

// Stop is called after the HTTP server has drained its requests.
func (p *Workspaces) Stop(ctx context.Context) error {
	p.mu.Lock()
	apps := p.open
	p.open = nil
	p.mu.Unlock()
	var errs []error
	for _, ws := range apps {
		errs = append(errs, ws.app.Stop(ctx))
	}
	return errors.Join(errs...)
}
