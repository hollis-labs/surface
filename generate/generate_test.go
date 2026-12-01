package generate

import (
	"context"
	"flag"
	"go/parser"
	"go/token"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

var update = flag.Bool("update", false, "rewrite the golden files in testdata/")

// tree is a repository with a go.mod for example.com/acme and an app directory cmd/acme.
func tree(t *testing.T) string {
	t.Helper()
	root := t.TempDir()
	if err := os.WriteFile(filepath.Join(root, "go.mod"), []byte("module example.com/acme\n\ngo 1.26\n"), 0o600); err != nil {
		t.Fatal(err)
	}
	return root
}

// full is an app with every field set: modules with a repository path, a package specifier and
// no web entry; sign-in; a log block; home, a menu and developer-only views.
func full() App {
	return App{
		Name: "acme", Title: "Acme <desk> & co", Addr: "127.0.0.1:9000", Auth: "identity",
		Log: map[string]any{"level": "debug", "format": "json"},
		Modules: []Module{
			{ID: "start", Import: "example.com/acme/modules/start", Web: "modules/start/web/index.tsx"},
			{ID: "notes", Import: "github.com/hollis-labs/surface/modules/notes", Web: "@surface/modules/notes"},
			{ID: "ops-feed", Import: "example.com/other/modules/ops-feed"},
		},
		Home: "start.home",
		Menu: &Menu{
			Groups: []MenuGroup{
				{ID: "work", Title: "Work", Order: 1},
				{ID: "work-notes", Title: "Notes", Parent: "work", Order: 2},
			},
			Items: []MenuItem{
				{View: "start.home", Order: 0},
				{View: "notes.list", Group: "work-notes", Order: 1, Title: "All notes"},
				{View: "ops-feed.raw", Group: "work", Order: 2, Hidden: true},
			},
			Pins: []MenuPin{
				{View: "notes.list", Args: map[string]any{"tag": "today", "limit": 20, "a": []any{"x", true}}, Icon: "star", Label: "Today"},
				{View: "start.home"},
			},
		},
		DevOnly: []string{"surface.gallery", "ops-feed.raw"},
	}
}

// minimal is an app with only what is required, and no app metadata.
func minimal() App {
	return App{Name: "acme", Modules: []Module{{ID: "start", Import: "example.com/acme/modules/start", Web: "modules/start/web/index.tsx"}}}
}

// outputs are the files Generate writes (substrate_wiring.go is substrate generate's), relative
// to the repository root, by golden name.
var outputs = map[string]string{
	"substrate.yaml":    "cmd/acme/substrate.yaml",
	"surface_wiring.go": "cmd/acme/surface_wiring.go",
	"main.go":           "cmd/acme/main.go",
	"embed.go":          "cmd/acme/webui/embed.go",
	"acme.ts":           "web/src/generated/acme.ts",
}

func run(t *testing.T, a App) string {
	t.Helper()
	root := tree(t)
	if err := Generate(context.Background(), root, "cmd/acme", a, Options{SkipSubstrate: true}); err != nil {
		t.Fatal(err)
	}
	return root
}

func read(t *testing.T, path string) string {
	t.Helper()
	b, err := os.ReadFile(path) //nolint:gosec // the test's own files
	if err != nil {
		t.Fatal(err)
	}
	return string(b)
}

// golden compares got with testdata/<dir>/<name>.golden, or rewrites it with -update.
func golden(t *testing.T, dir, name, got string) {
	t.Helper()
	path := filepath.Join("testdata", dir, name+".golden")
	if *update {
		if err := os.MkdirAll(filepath.Dir(path), 0o750); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(path, []byte(got), 0o600); err != nil {
			t.Fatal(err)
		}
		return
	}
	if want := read(t, path); got != want {
		t.Errorf("%s differs from %s (go test ./generate -update to accept):\n--- got\n%s\n--- want\n%s", name, path, got, want)
	}
}

// Every generated file, for an app with everything set and for one with nothing optional, is
// exactly the golden file: the wiring, the main, the embed, Substrate's manifest and the page's
// module list with its metadata.
func TestGenerateGolden(t *testing.T) {
	for name, a := range map[string]App{"full": full(), "minimal": minimal()} {
		t.Run(name, func(t *testing.T) {
			root := run(t, a)
			for g, rel := range outputs {
				golden(t, name, g, read(t, filepath.Join(root, rel)))
			}
			if _, err := os.Stat(filepath.Join(root, "cmd/acme/webui/dist/.gitkeep")); err != nil {
				t.Errorf("webui/dist/.gitkeep: %v", err)
			}
		})
	}
}

// The same inputs give the same bytes, run after run, whatever order a map ranges in, and
// whether the app directory is given relative to the root or absolute.
func TestGenerateDeterministic(t *testing.T) {
	first := run(t, full())
	for range 5 {
		root := tree(t)
		if err := Generate(context.Background(), root, filepath.Join(root, "cmd", "acme"), full(), Options{SkipSubstrate: true}); err != nil {
			t.Fatal(err)
		}
		for _, rel := range outputs {
			if a, b := read(t, filepath.Join(first, rel)), read(t, filepath.Join(root, rel)); a != b {
				t.Fatalf("%s differs between runs:\n%s\n---\n%s", rel, a, b)
			}
		}
	}
}

// An app beside go.mod is the module's own package: main.go imports "<module>/webui".
func TestGenerateAtRoot(t *testing.T) {
	root := tree(t)
	if err := Generate(context.Background(), root, ".", minimal(), Options{SkipSubstrate: true}); err != nil {
		t.Fatal(err)
	}
	if src := read(t, filepath.Join(root, "main.go")); !strings.Contains(src, "\t\"example.com/acme/webui\"\n") {
		t.Errorf("main.go at the root does not import example.com/acme/webui:\n%s", src)
	}
}

// Source and Command name another manifest and tool in the headers.
func TestGenerateSource(t *testing.T) {
	root := tree(t)
	if err := Generate(context.Background(), root, "cmd/acme", minimal(), Options{SkipSubstrate: true, Source: "manifold.yaml", Command: "manifold generate"}); err != nil {
		t.Fatal(err)
	}
	for _, rel := range []string{"cmd/acme/surface_wiring.go", "cmd/acme/main.go", "cmd/acme/webui/embed.go", "web/src/generated/acme.ts"} {
		if !strings.HasPrefix(read(t, filepath.Join(root, rel)), "// Code generated by surface from manifold.yaml; DO NOT EDIT.\n") {
			t.Errorf("%s: header does not name manifold.yaml", rel)
		}
	}
	if !strings.HasPrefix(read(t, filepath.Join(root, "cmd/acme/substrate.yaml")), "# Generated by `manifold generate` from manifold.yaml; DO NOT EDIT.\n") {
		t.Error("substrate.yaml: header does not name manifold generate")
	}
}

// An invalid app fails with an error that says what is wrong, and nothing is written.
func TestGenerateInvalid(t *testing.T) {
	mod := func(id string) Module { return Module{ID: id, Import: "example.com/acme/modules/" + id} }
	with := func(f func(*App)) App { a := minimal(); f(&a); return a }
	for _, tc := range []struct {
		name string
		app  App
		want string
	}{
		{"duplicate module", with(func(a *App) { a.Modules = []Module{mod("start"), mod("notes"), mod("start")} }), `module "start" is listed twice`},
		{"empty app name", with(func(a *App) { a.Name = "" }), `app name ""`},
		{"upper-case app name", with(func(a *App) { a.Name = "Acme" }), `app name "Acme"`},
		{"app name with a path", with(func(a *App) { a.Name = "../acme" }), `app name "../acme"`},
		{"bad module id", with(func(a *App) { a.Modules = []Module{mod("Start")} }), `module id "Start" is not valid`},
		{"module without import", with(func(a *App) { a.Modules = []Module{{ID: "start"}} }), `module "start" has no import path`},
		{"bad auth", with(func(a *App) { a.Auth = "oauth" }), `auth "oauth"`},
		{"duplicate dev-only", with(func(a *App) { a.DevOnly = []string{"a.b", "a.b"} }), `dev-only view "a.b" is listed twice`},
		{"duplicate group", with(func(a *App) { a.Menu = &Menu{Groups: []MenuGroup{{ID: "g"}, {ID: "g"}}} }), `menu group "g" is declared twice`},
		{"self-parented group", with(func(a *App) { a.Menu = &Menu{Groups: []MenuGroup{{ID: "g", Parent: "g"}}} }), `menu group "g" is its own parent`},
		{"item in an undeclared group", with(func(a *App) {
			a.Menu = &Menu{Groups: []MenuGroup{{ID: "work"}}, Items: []MenuItem{{View: "a.b", Group: "works"}}}
		}), `menu item "a.b": group "works" is not a declared group`},
		// The page's built-in groups are not declared groups: a declared menu replaces them.
		{"item in a built-in group", with(func(a *App) { a.Menu = &Menu{Items: []MenuItem{{View: "a.b", Group: "workspace"}}} }), `group "workspace" is not a declared group`},
		{"group with an undeclared parent", with(func(a *App) { a.Menu = &Menu{Groups: []MenuGroup{{ID: "g", Parent: "system"}}} }), `menu group "g": its parent "system" is not a declared group`},
		{"parent cycle", with(func(a *App) {
			a.Menu = &Menu{Groups: []MenuGroup{{ID: "top"}, {ID: "a", Parent: "c"}, {ID: "b", Parent: "a"}, {ID: "c", Parent: "b"}}}
		}), `menu group "a": its parents make a cycle (a › c › b › a)`},
		{"item placed twice", with(func(a *App) { a.Menu = &Menu{Items: []MenuItem{{View: "a.b"}, {View: "a.b"}}} }), `menu item "a.b" is placed twice`},
		{"pin without view", with(func(a *App) { a.Menu = &Menu{Pins: []MenuPin{{Label: "x"}}} }), "a menu pin has no view"},
		{"pin args not JSON", with(func(a *App) { a.Menu = &Menu{Pins: []MenuPin{{View: "a.b", Args: map[string]any{"f": func() {}}}}} }), "metadata"},
	} {
		t.Run(tc.name, func(t *testing.T) {
			root := tree(t)
			err := Generate(context.Background(), root, "cmd/acme", tc.app, Options{SkipSubstrate: true})
			if err == nil || !strings.Contains(err.Error(), tc.want) {
				t.Fatalf("error = %v; want one containing %q", err, tc.want)
			}
			entries, _ := os.ReadDir(root)
			if len(entries) != 1 { // go.mod only
				t.Errorf("an invalid app wrote files: %v", entries)
			}
		})
	}
	// Positive control for "nothing written": a valid app in the same form writes beside go.mod.
	root := run(t, minimal())
	if entries, _ := os.ReadDir(root); len(entries) == 1 {
		t.Error("a valid app wrote nothing: the check above cannot tell")
	}
}

// Normalize fills the defaults Generate uses and is the same twice; it needs no module resolved.
func TestNormalize(t *testing.T) {
	a := App{Name: "acme", Auth: "off", Modules: []Module{{ID: "start"}}}
	if err := Normalize(&a); err != nil {
		t.Fatal(err)
	}
	if a.Title != "acme" || a.Addr != DefaultAddr || a.Auth != "" {
		t.Errorf("defaults: title %q, addr %q, auth %q", a.Title, a.Addr, a.Auth)
	}
	b := a
	if err := Normalize(&b); err != nil || b.Title != a.Title || b.Addr != a.Addr || b.Auth != a.Auth {
		t.Errorf("a second Normalize changed the app or failed: %v", err)
	}
	// A declared menu whose groups nest properly passes.
	a.Menu = &Menu{Groups: []MenuGroup{{ID: "a"}, {ID: "b", Parent: "a"}, {ID: "c", Parent: "b"}}, Items: []MenuItem{{View: "x", Group: "c"}, {View: "y"}}}
	if err := Normalize(&a); err != nil {
		t.Errorf("a valid nested menu: %v", err)
	}
}

// ModulePath reads go.mod's module line, and says when there is none.
func TestModulePath(t *testing.T) {
	if got, err := ModulePath(tree(t)); err != nil || got != "example.com/acme" {
		t.Errorf("ModulePath = %q, %v", got, err)
	}
	root := t.TempDir()
	if err := os.WriteFile(filepath.Join(root, "go.mod"), []byte("go 1.26\n"), 0o600); err != nil {
		t.Fatal(err)
	}
	if _, err := ModulePath(root); err == nil || !strings.Contains(err.Error(), "no module line") {
		t.Errorf("a go.mod with no module line: %v", err)
	}
}

// An app directory outside the repository is refused.
func TestGenerateOutsideRoot(t *testing.T) {
	root := tree(t)
	err := Generate(context.Background(), filepath.Join(root, "sub"), root, minimal(), Options{SkipSubstrate: true})
	if err == nil || !strings.Contains(err.Error(), "not inside") {
		t.Fatalf("error = %v; want one saying the directory is not inside the root", err)
	}
}

// A core-only app must generate valid wiring without importing optional implementations.
func TestCoreOnly(t *testing.T) {
	root := run(t, App{Name: "acme"})
	raw, err := os.ReadFile(filepath.Join(root, "cmd/acme/surface_wiring.go"))
	if err != nil {
		t.Fatal(err)
	}
	f, err := parser.ParseFile(token.NewFileSet(), "surface_wiring.go", raw, parser.AllErrors)
	if err != nil {
		t.Fatal(err)
	}
	if len(f.Imports) != 0 {
		t.Fatalf("core-only wiring imports %v", f.Imports)
	}
	page, err := os.ReadFile(filepath.Join(root, "web/src/generated/acme.ts"))
	if err != nil {
		t.Fatal(err)
	}
	if !strings.Contains(string(page), "export const modules: Record<string, ModuleWeb> = {\n\n}") {
		t.Fatalf("core-only page has nonempty module wiring: %s", page)
	}
}
