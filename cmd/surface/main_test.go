package main

import (
	"context"
	"go/parser"
	"go/token"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"testing"

	gen "github.com/hollis-labs/surface/generate"
)

// repo writes a repository with go.mod, a local module modules/start (so load needs no go
// command), and surface.yaml in dir (relative to the root).
func repo(t *testing.T, dir string) (root, manifest string) {
	t.Helper()
	root = t.TempDir()
	files := map[string]string{
		"go.mod":                           "module example.com/acme\n\ngo 1.26\n",
		"modules/start/start.go":           "package start\n",
		filepath.Join(dir, "surface.yaml"): "app: acme\nmodules:\n  - start\n",
	}
	for name, body := range files {
		p := filepath.Join(root, name)
		if err := os.MkdirAll(filepath.Dir(p), 0o750); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(p, []byte(body), 0o600); err != nil {
			t.Fatal(err)
		}
	}
	return root, filepath.Join(root, dir, "surface.yaml")
}

// webuiImport parses the generated main.go and returns the import ending in /webui.
func webuiImport(t *testing.T, src string) string {
	t.Helper()
	f, err := parser.ParseFile(token.NewFileSet(), "main.go", src, parser.ImportsOnly)
	if err != nil {
		t.Fatalf("main.go does not parse: %v\n%s", err, src)
	}
	for _, imp := range f.Imports {
		p, _ := strconv.Unquote(imp.Path.Value)
		if filepath.Base(p) == "webui" {
			return p
		}
	}
	t.Fatalf("main.go imports no webui package:\n%s", src)
	return ""
}

// The app's package, and so main.go's webui import, for surface.yaml at the repository root
// and in cmd/<app>. At the root it once read "example.com/acme/./webui", which Go rejects.
func TestLoadAppPackage(t *testing.T) {
	for _, tc := range []struct{ dir, pkg, rel string }{
		{".", "example.com/acme", "."},
		{"cmd/acme", "example.com/acme/cmd/acme", "cmd/acme"},
	} {
		t.Run(tc.dir, func(t *testing.T) {
			_, manifest := repo(t, tc.dir)
			a, err := load(manifest)
			if err != nil {
				t.Fatal(err)
			}
			if a.rel != tc.rel {
				t.Errorf("rel = %q; want %q", a.rel, tc.rel)
			}
			if got := a.Modules[0].Import; got != "example.com/acme/modules/start" {
				t.Errorf("module import = %q", got)
			}
			if err = gen.Generate(context.Background(), a.root, a.dir, a.spec(), gen.Options{SkipSubstrate: true}); err != nil {
				t.Fatal(err)
			}
			src, err := os.ReadFile(filepath.Join(a.dir, "main.go")) //nolint:gosec // the test's own temporary directory
			if err != nil {
				t.Fatal(err)
			}
			if got, want := webuiImport(t, string(src)), tc.pkg+"/webui"; got != want {
				t.Errorf("main.go imports %q, want %q", got, want)
			}
		})
	}
}

// load applies the generate package's checks and defaults (it has none of its own to drift):
// the same messages, the file named first.
func TestLoadUsesLibraryChecks(t *testing.T) {
	for _, tc := range []struct{ yaml, want string }{
		{"app: Acme\nmodules: [start]\n", `app name "Acme"`},
		{"app: acme\nauth: oauth\nmodules: [start]\n", `auth "oauth": must be off or identity`},
		{"app: acme\nmodules: [start, start]\n", `module "start" is listed twice`},
		{"app: acme\nmodules: [../x]\n", `module id "../x" is not valid`},
	} {
		_, manifest := repo(t, ".")
		if err := os.WriteFile(manifest, []byte(tc.yaml), 0o600); err != nil {
			t.Fatal(err)
		}
		_, err := load(manifest)
		if err == nil || !strings.Contains(err.Error(), tc.want) || !strings.HasPrefix(err.Error(), manifest+": ") {
			t.Errorf("%q: error = %v; want %q after the file name", tc.yaml, err, tc.want)
		}
	}
	// Positive control: the library's defaults arrive.
	_, manifest := repo(t, ".")
	a, err := load(manifest)
	if err != nil {
		t.Fatal(err)
	}
	if a.Title != "acme" || a.Addr != gen.DefaultAddr || a.Auth != "" {
		t.Errorf("defaults: title %q, addr %q, auth %q", a.Title, a.Addr, a.Auth)
	}
}

// build finds the page's Vite config in web/ (this repository's layout) or at the root (the
// surface-desk preset's), and says which it looked for when there is neither.
func TestViteConfig(t *testing.T) {
	root := t.TempDir()
	if _, err := viteConfig(root); err == nil {
		t.Fatal("no config: want an error")
	}
	if err := os.WriteFile(filepath.Join(root, "vite.config.ts"), nil, 0o600); err != nil {
		t.Fatal(err)
	}
	if got, err := viteConfig(root); err != nil || got != "vite.config.ts" {
		t.Fatalf("root config: %q, %v", got, err)
	}
	if err := os.MkdirAll(filepath.Join(root, "web"), 0o750); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(root, "web", "vite.config.ts"), nil, 0o600); err != nil {
		t.Fatal(err)
	}
	if got, err := viteConfig(root); err != nil || got != "web/vite.config.ts" {
		t.Fatalf("web config first: %q, %v", got, err)
	}
}

func TestLoadExplicitSourcesAndCoreOnly(t *testing.T) {
	for _, contents := range []string{
		"app: acme\nmodules: []\n",
		"app: acme\nmodules:\n  - id: notes\n    import: example.com/reusable/notes\n    web: '@example/notes'\n",
	} {
		_, manifest := repo(t, ".")
		if err := os.WriteFile(manifest, []byte(contents), 0o600); err != nil {
			t.Fatal(err)
		}
		a, err := load(manifest)
		if err != nil {
			t.Fatal(err)
		}
		if len(a.Modules) > 0 && (a.Modules[0].Import != "example.com/reusable/notes" || a.Modules[0].Web != "@example/notes") {
			t.Fatalf("explicit sources were rewritten: %+v", a.Modules)
		}
		if err := gen.Generate(context.Background(), a.root, a.dir, a.spec(), gen.Options{SkipSubstrate: true}); err != nil {
			t.Fatal(err)
		}
	}
}

func TestLoadPreservesExplicitWebWithInferredGoImport(t *testing.T) {
	root, manifest := repo(t, ".")
	web := filepath.Join(root, "modules/start/web")
	if err := os.MkdirAll(web, 0o750); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(web, "index.tsx"), nil, 0o600); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(manifest, []byte("app: acme\nmodules:\n  - id: start\n    web: '@example/start'\n"), 0o600); err != nil {
		t.Fatal(err)
	}
	a, err := load(manifest)
	if err != nil {
		t.Fatal(err)
	}
	if got := a.Modules[0]; got.Import != "example.com/acme/modules/start" || got.Web != "@example/start" {
		t.Fatalf("inference replaced an explicit source: %+v", got)
	}
}

func TestLoadUsesNearestModuleAndRejectsImplicitSharedSource(t *testing.T) {
	root, _ := repo(t, ".")
	nested := filepath.Join(root, "examples")
	if err := os.MkdirAll(nested, 0o750); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(nested, "go.mod"), []byte("module example.com/consumer\n\ngo 1.26\n"), 0o600); err != nil {
		t.Fatal(err)
	}
	manifest := filepath.Join(nested, "surface.yaml")
	// A module in the enclosing repository must not become this consumer's module.
	if err := os.WriteFile(manifest, []byte("app: consumer\nmodules: [start]\n"), 0o600); err != nil {
		t.Fatal(err)
	}
	if _, err := load(manifest); err == nil || !strings.Contains(err.Error(), "declare its import and web source explicitly") {
		t.Fatalf("missing app-local source: %v", err)
	}
	if err := os.WriteFile(manifest, []byte("app: consumer\nmodules:\n  - id: start\n    import: example.com/collection/start\n    web: '@example/start'\n"), 0o600); err != nil {
		t.Fatal(err)
	}
	a, err := load(manifest)
	if err != nil {
		t.Fatal(err)
	}
	if a.root != nested || a.rel != "." {
		t.Fatalf("wrong consumer root: %s / %s", a.root, a.rel)
	}
	if err = gen.Generate(context.Background(), a.root, a.dir, a.spec(), gen.Options{SkipSubstrate: true}); err != nil {
		t.Fatal(err)
	}
	src, err := os.ReadFile(filepath.Join(nested, "main.go")) //nolint:gosec // test fixture
	if err != nil {
		t.Fatal(err)
	}
	if got := webuiImport(t, string(src)); got != "example.com/consumer/webui" {
		t.Fatalf("webui import %s", got)
	}
}
