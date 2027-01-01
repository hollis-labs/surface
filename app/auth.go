package app

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"time"

	smodule "github.com/hollis-labs/substrate/module"
	"github.com/hollis-labs/substrate/modules/auth"
	"github.com/hollis-labs/substrate/modules/identity"

	"github.com/hollis-labs/surface/core"
	"github.com/hollis-labs/surface/module"
)

// Sign-in. An app whose surface.yaml says auth: identity runs Substrate's identity module
// (people, sessions, API keys, roles) in front of everything it serves:
//
//   - Substrate's own handler serves the identity routes (/api/setup, /api/login,
//     /api/identity/..., /api/token, /api/pair) behind its guard and scope table;
//   - every other /api and /mcp request must carry a credential the identity module verifies
//     (the session cookie, which identity.Middleware turns into the bearer, an API key, or a
//     token minted from either), and the caller needs "<app>.read" to read and "<app>.use" to
//     change anything; module routes marked module.Public are let through;
//   - the page itself and its assets are served to anyone (it shows the sign-in).
//
// Loopback is not trusted: agents run on the same hosts. The CLI client signs its calls with
// an operator key it keeps in the data directory (operatorKey).

// AuthIdentity is the Config.Auth value that turns sign-in on.
const AuthIdentity = "identity"

// identityPaths are the routes Substrate's identity module serves, which go to Substrate's
// handler (with /healthz).
var identityPaths = []string{"/healthz", "/api/setup", "/api/login", "/api/logout", "/api/password", "/api/token", "/api/pair", "/api/passkey/", "/api/invite/", "/api/recover", "/api/recover/", "/api/identity/"}

type appEndpoints interface {
	Handler() http.Handler
	PublicRoute(*http.Request) bool
	ServeScopedChat(http.ResponseWriter, *http.Request, string) bool
}

// authHandler wraps the core's handler in sign-in, for Config.Auth == AuthIdentity.
func authHandler(cfg Config, sapp *smodule.App, a appEndpoints, substrateHandler http.Handler) (http.Handler, error) {
	svc := identity.From(sapp)
	if svc == nil || auth.Guard(sapp) == nil {
		return nil, errors.New("auth: identity needs Substrate's auth and identity modules: regenerate the app (`surface generate`) after setting auth: identity")
	}
	mux := http.NewServeMux()
	for _, p := range identityPaths {
		mux.Handle(p, substrateHandler)
	}
	// Only forward routes actually registered by the optional Substrate module.
	for _, route := range smodule.Routes(sapp) {
		if route.Path == "/api/connections" || strings.HasPrefix(route.Path, "/api/connections/") {
			mux.Handle(route.Pattern(), substrateHandler)
		}
	}
	mux.Handle("/", &gate{name: cfg.Name, sapp: sapp, svc: svc, core: a, next: a.Handler()})
	return svc.Middleware(mux), nil
}

// gate lets a request reach the core only with a credential, except the page and public
// module routes.
type gate struct {
	name string
	sapp *smodule.App
	svc  *identity.Service
	core appEndpoints
	next http.Handler
}

// ServeHTTP is the sign-in gate. Auth-off window (owner decision 2026-12-27, tesseract
// 01MAVFTAABKSTCPCFSKKBEDWHJ): when Substrate's auth.mode is off, a request without a valid
// credential is served as the owner-role operator, named by X-Caller-Principal when it gives one.
// A valid credential (a session cookie, an API key, a token) still takes the normal path below.
func (g *gate) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	if gd := auth.Guard(g.sapp); gd != nil && string(gd.Mode()) == "off" {
		if tok, ok := strings.CutPrefix(r.Header.Get("Authorization"), "Bearer "); ok && strings.TrimSpace(tok) != "" {
			if p, err := auth.Verify(r.Context(), g.sapp, strings.TrimSpace(tok)); err == nil && p.Verified {
				g.serveEnforced(w, r)
				return
			}
		}
		path := r.URL.Path
		guarded := strings.HasPrefix(path, "/api/") || path == "/mcp" || strings.HasPrefix(path, "/mcp/")
		if !guarded || g.core.PublicRoute(r) {
			g.next.ServeHTTP(w, r)
			return
		}
		id := strings.TrimSpace(r.Header.Get("X-Caller-Principal"))
		if id == "" {
			id = "operator(off-mode)"
		}
		u := module.User{ID: id, Kind: "service", DisplayName: "operator (auth off)", Scopes: []string{"*"}, Role: "owner"}
		g.next.ServeHTTP(w, r.WithContext(module.WithUser(r.Context(), u)))
		return
	}
	g.serveEnforced(w, r)
}

func (g *gate) serveEnforced(w http.ResponseWriter, r *http.Request) {
	path := r.URL.Path
	guarded := strings.HasPrefix(path, "/api/") || path == "/mcp" || strings.HasPrefix(path, "/mcp/")
	if !guarded || g.core.PublicRoute(r) || publicVersion(r) {
		g.next.ServeHTTP(w, r)
		return
	}
	token, ok := strings.CutPrefix(r.Header.Get("Authorization"), "Bearer ")
	if !ok || strings.TrimSpace(token) == "" {
		authFail(w, http.StatusUnauthorized, "unauthorized", "sign in first")
		return
	}
	p, err := auth.Verify(r.Context(), g.sapp, strings.TrimSpace(token))
	if err != nil || !p.Verified {
		authFail(w, http.StatusUnauthorized, "unauthorized", "the session ended or the credential is not valid: sign in again")
		return
	}
	need := g.name + ".use"
	if r.Method == http.MethodGet || r.Method == http.MethodHead || r.Method == http.MethodOptions {
		need = g.name + ".read"
	}
	if !p.HasScope(need) {
		// An exact chat grant never acquires general read or use permission.
		if len(p.Scopes) == 1 && strings.HasPrefix(p.Scopes[0], g.name+".chat.") && strings.HasPrefix(p.ID, "key:") {
			if r.Method == http.MethodGet && strings.HasSuffix(path, "/events") {
				ctx, cancel := context.WithCancel(r.Context())
				defer cancel()
				r = r.WithContext(ctx)
				go g.watchChatKey(ctx, cancel, strings.TrimSpace(token), p.ID, p.Scopes[0])
			}
			if g.core.ServeScopedChat(w, r, p.Scopes[0]) {
				return
			}
		}
		authFail(w, http.StatusForbidden, "scope_required", "this needs "+need)
		return
	}
	u := module.User{ID: p.ID, Kind: p.Kind, DisplayName: p.Display, Scopes: p.Scopes, For: p.Parent}
	if id, ok := strings.CutPrefix(p.ID, "user:"); ok {
		u.ID, u.Kind = id, "user"
		if pu, err := g.svc.User(r.Context(), id); err == nil {
			u.Username, u.DisplayName, u.Role = pu.Username, pu.DisplayName, pu.Role
		}
	} else if u.Kind == "" {
		u.Kind = "service"
	}
	if _, personal := g.core.(*core.Workspaces); personal && u.Person() {
		if u.Role == "" {
			authFail(w, http.StatusForbidden, "account_required", "account unavailable")
			return
		}
		if r.Method == http.MethodGet && (strings.HasSuffix(path, "/events") || strings.Contains(r.Header.Get("Accept"), "text/event-stream")) {
			ctx, cancel := context.WithCancel(r.Context())
			defer cancel()
			r = r.WithContext(ctx)
			go g.watchSession(ctx, cancel, strings.TrimSpace(token), u, need)
		}
	}
	g.next.ServeHTTP(w, r.WithContext(module.WithUser(r.Context(), u)))
}

// publicVersion is GET or HEAD /api/version: the build's version, revision and asset status,
// which carry no secret. A tool that only reads versions (the Manifold Studio Fleet view) then needs no key,
// where <app>.read would also read all of the app's data.
func publicVersion(r *http.Request) bool {
	return r.URL.Path == "/api/version" && (r.Method == http.MethodGet || r.Method == http.MethodHead)
}

func authFail(w http.ResponseWriter, status int, code, msg string) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(map[string]string{"code": code, "message": msg, "error": msg})
}

// operatorKeyFile is where the CLI keeps its key, in the data directory.
const operatorKeyFile = "operator.key"

// operatorKey is the CLI's credential for an app with sign-in: an API key with every scope,
// kept 0600 in the data directory, made on first use. Whoever can run the binary against the
// data already controls the app (the identity module's trust statement); the key makes that
// authority usable over the API without trusting loopback.
func operatorKey(ctx context.Context, sapp *smodule.App, dataDir string) (string, error) {
	path := filepath.Join(dataDir, operatorKeyFile)
	if b, err := os.ReadFile(path); err == nil { //nolint:gosec // the app's own data directory
		if k := strings.TrimSpace(string(b)); k != "" {
			return k, nil
		}
	}
	svc := identity.From(sapp)
	if svc == nil {
		return "", errors.New("auth: the identity module is not started")
	}
	key, _, err := svc.CreateKey(ctx, identity.KeyInput{Name: "local operator (CLI)", Scopes: []string{"*"}, CreatedBy: identity.LocalOperator})
	if errors.Is(err, identity.ErrNoOwner) {
		return "", fmt.Errorf("no owner yet: create one first (`%s identity setup-link --url <app URL>`)", sapp.Name)
	}
	if err != nil {
		return "", err
	}
	f, err := os.OpenFile(path, os.O_WRONLY|os.O_CREATE|os.O_EXCL, 0o600) //nolint:gosec // the app's own data directory
	if err != nil {
		return "", fmt.Errorf("keep the operator key: %w", err)
	}
	if _, err := f.WriteString(key + "\n"); err != nil {
		_ = f.Close()
		return "", err
	}
	return key, f.Close()
}

// identityKeys is module.Keys over Substrate's identity module.
// keyEvent is a Substrate key event as modules see it (module.KeyEvent).
func keyEvent(e identity.KeyEvent) module.KeyEvent {
	out := module.KeyEvent{Action: e.Action, ID: e.Key.ID, Name: e.Key.Name, Scopes: e.Key.Scopes,
		CreatedBy: e.Key.CreatedBy, By: e.By, At: e.At}
	if !e.Key.ExpiresAt.IsZero() {
		t := e.Key.ExpiresAt
		out.ExpiresAt = &t
	}
	return out
}

type identityKeys struct {
	sapp *smodule.App
	svc  *identity.Service
}

func (k identityKeys) Create(ctx context.Context, r module.KeyRequest) (module.Key, error) {
	secret, cred, err := k.svc.CreateKey(ctx, identity.KeyInput{Name: r.Name, Scopes: r.Scopes, TTL: r.TTL, CreatedBy: r.CreatedBy})
	if err != nil {
		return module.Key{}, err
	}
	return module.Key{ID: cred.ID, Secret: secret}, nil
}

func (k identityKeys) Revoke(ctx context.Context, id string) error {
	err := k.svc.RevokeKey(ctx, id)
	if errors.Is(err, identity.ErrNotFound) {
		return module.ErrKeyNotFound
	}
	return err
}

func (k identityKeys) Verify(ctx context.Context, token string) (module.Caller, error) {
	p, err := auth.Verify(ctx, k.sapp, strings.TrimSpace(token))
	if err != nil || !p.Verified {
		return module.Caller{}, module.ErrBadKey
	}
	kind := p.Kind
	if strings.HasPrefix(p.ID, "user:") {
		kind = "user"
	} else if kind == "" {
		kind = "service"
	}
	return module.Caller{ID: p.ID, Kind: kind, Name: p.Display, Scopes: p.Scopes, For: p.Parent}, nil
}

// Normal requests authenticate on each use. Also end a long-lived event
// stream promptly after expiry or revocation.
func (g *gate) watchChatKey(ctx context.Context, cancel context.CancelFunc, token, id, scope string) {
	ticker := time.NewTicker(5 * time.Second)
	defer ticker.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
			p, err := auth.Verify(ctx, g.sapp, token)
			if err != nil || !p.Verified || p.ID != id || len(p.Scopes) != 1 || p.Scopes[0] != scope {
				cancel()
				return
			}
		}
	}
}

func (g *gate) watchSession(ctx context.Context, cancel context.CancelFunc, token string, u module.User, need string) {
	ticker := time.NewTicker(5 * time.Second)
	defer ticker.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
			p, err := auth.Verify(ctx, g.sapp, token)
			if err != nil || !p.Verified || p.ID != "user:"+u.ID || !p.HasScope(need) {
				cancel()
				return
			}
			account, err := g.svc.User(ctx, u.ID)
			if err != nil || account.Role != u.Role {
				cancel()
				return
			}
		}
	}
}
