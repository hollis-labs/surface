package scaffolding_test

import (
	"encoding/json"
	"go/ast"
	"go/format"
	"go/parser"
	"go/token"
	"html"
	"io/fs"
	"path/filepath"
	"strconv"
	"strings"
	"testing"

	"gopkg.in/yaml.v3"

	"github.com/hollis-labs/substrate/folio"
	"github.com/hollis-labs/substrate/folio/service"
)

// A title is free text a person types. Every output it reaches has to carry it as text: a Go string
// literal, HTML element text. The other inputs are held by patterns to characters that need no escaping.
const hostileTitle = `My "Notes" \ C:\path <b>bold</b> & &amp; </title><script>window.titleProbe=1</script>`

func TestSurfacePresets_TitleIsEscaped(t *testing.T) {
	for _, preset := range []string{"surface-app", "surface-desk"} {
		t.Run(preset, func(t *testing.T) {
			dir := renderSurface(t, preset, map[string]any{"repo_name": "escape-probe", "title": hostileTitle})

			// HTML: the title is element text and nothing else; no markup escapes it.
			page := readFile(t, filepath.Join(dir, "index.html"))
			head, _, _ := strings.Cut(page, "</head>")
			if strings.Contains(head, "<script") || strings.Count(page, "</title>") != 1 {
				t.Fatalf("index.html carries the title as markup:\n%s", page)
			}
			start := strings.Index(page, "<title>") + len("<title>")
			end := strings.Index(page, "</title>")
			if got := html.UnescapeString(page[start:end]); got != hostileTitle {
				t.Errorf("index.html title reads %q, want %q", got, hostileTitle)
			}

			parseEveryDataFile(t, dir)
			if preset == "surface-desk" {
				// The app's title is surface.yaml's, and the wiring generated from it carries it.
				var m struct{ Title string }
				if err := yaml.Unmarshal([]byte(readFile(t, filepath.Join(dir, "cmd/escape-probe/surface.yaml"))), &m); err != nil {
					t.Fatal(err)
				}
				if m.Title != hostileTitle {
					t.Errorf("surface.yaml title reads %q, want %q", m.Title, hostileTitle)
				}
				checkGoTitle(t, filepath.Join(dir, "cmd/escape-probe/surface_wiring.go"))
				generated := readFile(t, filepath.Join(dir, "web/src/generated/escape-probe.ts"))
				if !strings.Contains(generated, "title: "+strconv.Quote(hostileTitle)+" }") {
					t.Errorf("web/src/generated/escape-probe.ts does not carry the title as one string literal:\n%s", generated)
				}
			}
		})
	}
}

// checkGoTitle parses and gofmt-checks the generated wiring and reads the surfaceTitle constant back.
func checkGoTitle(t *testing.T, path string) {
	t.Helper()
	src := readFile(t, path)
	formatted, err := format.Source([]byte(src))
	if err != nil {
		t.Fatalf("%s is not valid Go: %v", path, err)
	}
	if string(formatted) != src {
		t.Errorf("%s is not gofmt-clean", path)
	}
	file, err := parser.ParseFile(token.NewFileSet(), path, src, 0)
	if err != nil {
		t.Fatal(err)
	}
	var got string
	found := false
	ast.Inspect(file, func(n ast.Node) bool {
		spec, ok := n.(*ast.ValueSpec)
		if !ok || len(spec.Names) != 1 || spec.Names[0].Name != "surfaceTitle" || len(spec.Values) != 1 {
			return true
		}
		lit, ok := spec.Values[0].(*ast.BasicLit)
		if !ok || lit.Kind != token.STRING {
			t.Fatalf("surfaceTitle is not a string literal")
		}
		got, err = strconv.Unquote(lit.Value)
		if err != nil {
			t.Fatal(err)
		}
		found = true
		return true
	})
	if !found {
		t.Fatalf("%s has no surfaceTitle constant", path)
	}
	if got != hostileTitle {
		t.Errorf("%s surfaceTitle is %q, want %q", path, got, hostileTitle)
	}
}

// parseEveryDataFile parses every generated JSON and YAML file, so a value written into one cannot break it.
func parseEveryDataFile(t *testing.T, dir string) {
	t.Helper()
	err := filepath.WalkDir(dir, func(path string, d fs.DirEntry, err error) error {
		if err != nil || d.IsDir() {
			return err
		}
		var v any
		switch filepath.Ext(path) {
		case ".json":
			if err := json.Unmarshal([]byte(readFile(t, path)), &v); err != nil {
				t.Errorf("%s is not valid JSON: %v", path, err)
			}
		case ".yml", ".yaml":
			if err := yaml.Unmarshal([]byte(readFile(t, path)), &v); err != nil {
				t.Errorf("%s is not valid YAML: %v", path, err)
			}
		}
		return nil
	})
	if err != nil {
		t.Fatal(err)
	}
}

// A title is one line: control characters (a newline would break the Markdown heading) are refused
// before anything is written.
func TestSurfacePresets_TitleIsOneLine(t *testing.T) {
	for _, preset := range []string{"surface-app", "surface-desk"} {
		for _, title := range []string{"Two\nLines", "Tab\there", "Bell\x07"} {
			target := filepath.Join(t.TempDir(), "app")
			svc := service.New(service.Options{BundledFS: surfaceCatalog(t), BundledRoot: "presets", UserDir: t.TempDir(), FolioVersion: folio.Version})
			_, err := svc.New(service.NewOptions{PresetID: preset, TargetDir: target, Inputs: map[string]any{"repo_name": "line-probe", "title": title}})
			if err == nil {
				t.Errorf("%s accepted the title %q", preset, title)
			}
		}
	}
}
