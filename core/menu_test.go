package core

import (
	"context"
	"encoding/json"
	"net/http/httptest"
	"path/filepath"
	"testing"

	"github.com/hollis-labs/surface/module"
)

// menuHintMod declares a view with a menu group hint and a developer-only view.
type menuHintMod struct{ module.Base }

func (menuHintMod) Manifest() module.Manifest {
	return module.Manifest{ID: "menuhint", Title: "Menu hint", Version: "0.0.1",
		Views: []module.View{
			{ID: "menuhint", Title: "Hinted", Menu: true, Group: "tools", Render: module.Component("menuhint/main")},
			{ID: "menuhint.debug", Title: "Debug", Menu: true, DevOnly: true, Render: module.Component("menuhint/debug")},
			{ID: "menuhint.plain", Title: "Plain", Menu: true, Render: module.Component("menuhint/plain")},
		}}
}

func init() { module.Register(menuHintMod{}) }

// A view's menu group hint and developer-only flag reach the page in the app's manifest, and
// the core's Components gallery is developer-only; a dev-only view still opens by command.
func TestViewMenuHintsReachThePage(t *testing.T) {
	srv := boot(t, "menuhint")
	var app struct {
		Views []map[string]any `json:"views"`
	}
	if code := do(t, srv, "GET", "/api/app", "", &app); code != 200 {
		t.Fatalf("GET /api/app: %d", code)
	}
	byID := map[string]map[string]any{}
	for _, v := range app.Views {
		byID[v["id"].(string)] = v
	}
	if v := byID["menuhint"]; v["group"] != "tools" || v["dev_only"] != nil {
		t.Fatalf("hinted view: %v", v)
	}
	if v := byID["menuhint.debug"]; v["dev_only"] != true {
		t.Fatalf("dev-only view: %v", v)
	}
	if v := byID["menuhint.plain"]; v["group"] != nil || v["dev_only"] != nil {
		t.Fatalf("a view with neither has the keys: %v", v)
	}
	if v := byID["surface.gallery"]; v["dev_only"] != true || v["menu"] != true {
		t.Fatalf("the gallery is not dev-only: %v", v)
	}
	if v := byID["surface.workflows"]; v["dev_only"] != true || v["menu"] != true || v["title"] != "Workflow samples" {
		t.Fatalf("the workflow samples are not dev-only, or not titled so: %v", v)
	}
	// Discovery, not access: the open command is there and opens it.
	var out map[string]any
	if code := do(t, srv, "POST", "/api/commands/open.surface.gallery", `{}`, &out); code >= 400 {
		t.Fatalf("open.surface.gallery: %d %v", code, out)
	}
	if code := do(t, srv, "POST", "/api/commands/open.surface.workflows", `{}`, &out); code >= 400 {
		t.Fatalf("open.surface.workflows: %d %v", code, out)
	}
	if code := do(t, srv, "POST", "/api/commands/open.menuhint.debug", `{}`, &out); code >= 400 {
		t.Fatalf("open.menuhint.debug: %d %v", code, out)
	}
}

// surface.nav_config, the person's menu arrangement, is a declared owner-only object setting:
// stored in the app's database (so it follows the person to another browser), refused to the
// agent, and reset to an empty object.
func TestNavConfigIsAServerStoredOwnerSetting(t *testing.T) {
	t.Setenv("SURFACE_AGENT_CONFIG", filepath.Join(t.TempDir(), "absent.json"))
	ctx := context.Background()
	dir := t.TempDir()
	start := func() (*App, *httptest.Server) {
		app, err := New(ctx, Options{Name: "navtest", Title: "Nav test", DataDir: dir, Modules: []string{}})
		if err != nil {
			t.Fatal(err)
		}
		if err = app.Start(ctx); err != nil {
			t.Fatal(err)
		}
		return app, httptest.NewServer(app.Handler())
	}
	entry := func(srv *httptest.Server) map[string]any {
		var list []map[string]any
		if code := do(t, srv, "GET", "/api/settings", "", &list); code != 200 {
			t.Fatalf("GET /api/settings: %d", code)
		}
		for _, e := range list {
			if e["full_key"] == "surface.nav_config" {
				return e
			}
		}
		t.Fatal("surface.nav_config is not declared")
		return nil
	}

	app, srv := start()
	e := entry(srv)
	if e["type"] != "object" || e["owner"] != true || e["set"] != false {
		t.Fatalf("declaration: %v", e)
	}
	if d, ok := e["default"].(map[string]any); !ok || len(d) != 0 {
		t.Fatalf("default: %v", e["default"])
	}

	cfg := `{"groups":[{"id":"mine","title":"Mine","order":5}],"items":[{"id":"notes","groupId":"mine","order":1,"hidden":false}]}`
	if code := do(t, srv, "PUT", "/api/settings/surface.nav_config", `{"value":`+cfg+`}`, nil); code >= 400 {
		t.Fatalf("PUT: %d", code)
	}
	if code := do(t, srv, "PUT", "/api/settings/surface.nav_config", `{"value":"not an object"}`, nil); code < 400 {
		t.Fatalf("a non-object was accepted: %d", code)
	}
	var res map[string]any
	if code := do(t, srv, "POST", "/api/tools/settings_set", `{"key":"surface.nav_config","value":{"groups":[]}}`, &res); code < 400 {
		t.Fatalf("the agent's settings_set changed the person's menu: %d %v", code, res)
	}
	srv.Close()
	_ = app.Stop(ctx)

	// Another start on the same data: the arrangement is the server's, not a browser's.
	app, srv = start()
	t.Cleanup(func() {
		srv.Close()
		_ = app.Stop(context.Background())
	})
	e = entry(srv)
	got, _ := json.Marshal(e["value"])
	var want any
	_ = json.Unmarshal([]byte(cfg), &want)
	wantRaw, _ := json.Marshal(want)
	if e["set"] != true || string(got) != string(wantRaw) {
		t.Fatalf("after a restart: set=%v value=%s, want %s", e["set"], got, wantRaw)
	}

	if code := do(t, srv, "DELETE", "/api/settings/surface.nav_config", "", nil); code >= 400 {
		t.Fatalf("DELETE: %d", code)
	}
	e = entry(srv)
	if d, ok := e["value"].(map[string]any); e["set"] != false || !ok || len(d) != 0 {
		t.Fatalf("after reset: %v", e)
	}
}
