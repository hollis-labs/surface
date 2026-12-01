package core

import (
	"context"
	"path/filepath"
	"strings"
	"testing"

	"github.com/hollis-labs/surface/module"
)

// openMod has one item view and one kind of item, which it also resolves as a reference.
type openMod struct {
	module.Base
	id, kind, view string // view: the view its Kind names (its own, unless a test says not)
}

func init() {
	module.Register(&openMod{id: "opentest", kind: "opentest.thing", view: "opentest.item"})
	module.Register(&openMod{id: "opentest-dup", kind: "opentest.thing", view: "opentest-dup.item"})
	module.Register(&openMod{id: "opentest-stray", kind: "opentest.stray", view: "surface.cite"})
}

func (m *openMod) Manifest() module.Manifest {
	man := module.Manifest{
		ID: m.id, Title: "Open test",
		Views: []module.View{{ID: m.id + ".item", Title: "Thing", Multi: true, Render: module.Component(m.id + "/item")}},
		Kinds: []module.Kind{{
			Kind: m.kind, View: m.view,
			Args: func(id string) map[string]any { return map[string]any{"path": id} },
			Key:  func(id string) string { return "thing:" + id },
			Title: func(_ context.Context, _ module.Host, id string) (string, error) {
				if strings.HasPrefix(id, "gone") {
					return "", module.ErrRefNotFound
				}
				return "Thing " + id, nil
			},
		}},
	}
	if m.id != "opentest" {
		return man // the others test what a bad declaration does, of kinds alone
	}
	man.Refs = []module.RefKind{{
		Kind: m.kind + "ref", Label: "Thing",
		Resolve: func(_ context.Context, _ module.Host, ids []string) (map[string]module.RefEntity, error) {
			out := map[string]module.RefEntity{}
			for _, id := range ids {
				out[id] = module.RefEntity{Title: "Ref " + id}
			}
			return out, nil
		},
	}, {
		// The same kind as the Kind: its entities open through it.
		Kind: m.kind, Label: "Thing",
		Resolve: func(_ context.Context, _ module.Host, ids []string) (map[string]module.RefEntity, error) {
			out := map[string]module.RefEntity{}
			for _, id := range ids {
				out[id] = module.RefEntity{Title: "Ref " + id}
			}
			return out, nil
		},
	}}
	return man
}

type itemOpen struct {
	Kind, ID, View, Key, Title, Module string
	Args                               map[string]any
	Fallback                           bool
}

func TestALinkToAnItemOpensWhereItsKindSays(t *testing.T) {
	srv := boot(t, "opentest", "citetest")

	// An escaped id with slashes, and the same id written with its slashes: one answer.
	for _, path := range []string{"/api/open/opentest.thing/notes%2Fdaily%2F2026-12-01.md", "/api/open/opentest.thing/notes/daily/2026-12-01.md"} {
		var o itemOpen
		if code := do(t, srv, "GET", path, "", &o); code != 200 {
			t.Fatalf("%s: %d", path, code)
		}
		if o.View != "opentest.item" || o.Args["path"] != "notes/daily/2026-12-01.md" || o.Key != "thing:notes/daily/2026-12-01.md" ||
			o.Title != "Thing notes/daily/2026-12-01.md" || o.Module != "opentest" || o.Fallback || o.ID != "notes/daily/2026-12-01.md" {
			t.Fatalf("%s: %+v", path, o)
		}
	}

	// A title that cannot be read is left out; the view says the item is not there.
	var gone itemOpen
	if code := do(t, srv, "GET", "/api/open/opentest.thing/gone-1", "", &gone); code != 200 || gone.Title != "" || gone.View != "opentest.item" {
		t.Fatalf("gone: %d %+v", code, gone)
	}

	// A kind no module declares opens in the record window, and the answer says so.
	var fb itemOpen
	if code := do(t, srv, "GET", "/api/open/torque.task/T-1", "", &fb); code != 200 {
		t.Fatalf("fallback: %d", code)
	}
	if fb.View != "surface.cite" || !fb.Fallback || fb.Args["kind"] != "torque.task" || fb.Args["id"] != "T-1" || fb.Module != "" || fb.Key != "torque.task:T-1" {
		t.Fatalf("fallback: %+v", fb)
	}
	// A fallback whose kind is a reference kind takes its title from the reference.
	var named itemOpen
	if code := do(t, srv, "GET", "/api/open/test.thing/T-1", "", &named); code != 200 || !named.Fallback || named.Title != "First" {
		t.Fatalf("fallback with a title: %d %+v", code, named)
	}

	// Not a link to an item.
	for _, path := range []string{"/api/open/Not%20A%20Kind/x", "/api/open/opentest.thing/%20"} {
		if code := do(t, srv, "GET", path, "", nil); code != 400 {
			t.Fatalf("%s: %d, want 400", path, code)
		}
	}

	// The manifest carries the kinds, for the page.
	var manifest struct {
		Modules []struct {
			ID    string
			Kinds []struct{ Kind, View string }
		}
	}
	do(t, srv, "GET", "/api/app", "", &manifest)
	found := false
	for _, m := range manifest.Modules {
		if m.ID == "opentest" && len(m.Kinds) == 1 && m.Kinds[0].Kind == "opentest.thing" && m.Kinds[0].View == "opentest.item" {
			found = true
		}
	}
	if !found {
		t.Fatalf("manifest kinds: %+v", manifest.Modules)
	}
}

func TestAReferenceOfADeclaredKindOpensThroughIt(t *testing.T) {
	srv := boot(t, "opentest")

	var res struct {
		Results map[string]*module.RefEntity
	}
	if code := do(t, srv, "GET", "/api/cite/resolve?kind=opentest.thing&id=a/b", "", &res); code != 200 {
		t.Fatalf("resolve: %d", code)
	}
	e := res.Results["a/b"]
	if e == nil || e.Open == nil || e.Open.Command != "surface.open" || e.Open.Args["kind"] != "opentest.thing" || e.Open.Args["id"] != "a/b" {
		t.Fatalf("derived open: %+v", e)
	}
	var rec module.RefEntity
	if code := do(t, srv, "GET", "/api/cite/record?kind=opentest.thing&id=a/b", "", &rec); code != 200 || rec.Open == nil || rec.Open.Command != "surface.open" {
		t.Fatalf("record open: %+v", rec)
	}
	// A reference kind with no item kind names no Open.
	if do(t, srv, "GET", "/api/cite/resolve?kind=opentest.thingref&id=x", "", &res); res.Results["x"] == nil || res.Results["x"].Open != nil {
		t.Fatalf("no kind, no open: %+v", res.Results["x"])
	}

	// The command it names opens the item's window, keyed, with its arguments.
	if code := do(t, srv, "POST", "/api/commands/surface.open", `{"args":{"kind":"opentest.thing","id":"a/b"}}`, nil); code != 200 {
		t.Fatalf("surface.open: %d", code)
	}
	var st struct {
		Wins []struct {
			View, Key, Title string
			Args             map[string]any
		}
	}
	do(t, srv, "GET", "/api/desk", "", &st)
	if len(st.Wins) != 1 || st.Wins[0].View != "opentest.item" || st.Wins[0].Key != "thing:a/b" || st.Wins[0].Args["path"] != "a/b" || st.Wins[0].Title != "Thing a/b" {
		t.Fatalf("desk: %+v", st.Wins)
	}
}

func TestAnItemKindIsDeclaredOnceAndOpensInItsModulesOwnView(t *testing.T) {
	t.Setenv("SURFACE_AGENT_CONFIG", filepath.Join(t.TempDir(), "absent.json"))
	ctx := context.Background()
	for _, c := range []struct {
		mods []string
		want string
	}{
		{[]string{"opentest", "opentest-dup"}, "declared by both"},
		{[]string{"opentest-stray"}, "not one of its views"},
	} {
		_, err := New(ctx, Options{Name: "opentest", DataDir: t.TempDir(), Modules: c.mods})
		if err == nil || !strings.Contains(err.Error(), c.want) {
			t.Fatalf("%v: %v, want %q", c.mods, err, c.want)
		}
	}
}
