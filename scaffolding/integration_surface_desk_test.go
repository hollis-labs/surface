package scaffolding_test

import (
	"encoding/json"
	"io/fs"
	"net/http"
	"os"
	"os/exec"
	"path"
	"path/filepath"
	"reflect"
	"regexp"
	"sort"
	"strings"
	"testing"
	"time"

	"gopkg.in/yaml.v3"

	"github.com/hollis-labs/surface/scaffolding"
)

// pins are what this Surface checkout is: its release (every @hollis-labs/surface-* package
// carries it; scripts/version.mjs keeps them one) and the Go toolchain and Substrate its go.mod
// requires. A rendered desk app must ask for the same, or it builds against a Substrate the
// Surface it requires was never tested with.
type pins struct{ Surface, Go, Substrate string }

func repoPins(t *testing.T) pins {
	t.Helper()
	var page struct{ Version string }
	if err := json.Unmarshal([]byte(readFile(t, "../packages/page/package.json")), &page); err != nil {
		t.Fatal(err)
	}
	return pins{Surface: page.Version, Go: goDirective(t, readFile(t, "../go.mod")), Substrate: substratePin(t, readFile(t, "../go.mod"))}
}

func goDirective(t *testing.T, gomod string) string {
	t.Helper()
	m := regexp.MustCompile(`(?m)^go (\S+)$`).FindStringSubmatch(gomod)
	if m == nil {
		t.Fatalf("no go directive in:\n%s", gomod)
	}
	return m[1]
}

func substratePin(t *testing.T, gomod string) string {
	t.Helper()
	m := regexp.MustCompile(`(?m)^\s*(?:require\s+)?github\.com/hollis-labs/substrate (v\S+)`).FindStringSubmatch(gomod)
	if m == nil {
		t.Fatalf("no github.com/hollis-labs/substrate requirement in:\n%s", gomod)
	}
	return m[1]
}

// TestSurfacePresets_PinsMatchRepository fails when a release moves Surface's version or its
// Substrate and the presets are left behind: every preset's default surface_version is this
// checkout's release, and a desk app's go.mod asks for this checkout's Go and Substrate.
func TestSurfacePresets_PinsMatchRepository(t *testing.T) {
	want := repoPins(t)
	for _, id := range []string{"surface-app", "surface-desk", "surface-ui"} {
		raw, err := fs.ReadFile(scaffolding.Presets, "presets/"+id+"/preset.yaml")
		if err != nil {
			t.Fatal(err)
		}
		var p struct {
			Inputs []struct {
				Name    string
				Default any
			}
		}
		if err := yaml.Unmarshal(raw, &p); err != nil {
			t.Fatal(err)
		}
		found := false
		for _, in := range p.Inputs {
			if in.Name == "surface_version" {
				found = true
				if in.Default != want.Surface {
					t.Errorf("%s: surface_version defaults to %v; this checkout is %s (packages/page/package.json)", id, in.Default, want.Surface)
				}
			}
		}
		if !found {
			t.Errorf("%s has no surface_version input", id)
		}
	}
	gomod := readFile(t, filepath.Join(renderSurface(t, "surface-desk", map[string]any{"repo_name": "pin-drift"}), "go.mod"))
	if got := goDirective(t, gomod); got != want.Go {
		t.Errorf("desk go.mod: go %s; this checkout's go.mod says %s", got, want.Go)
	}
	if got := substratePin(t, gomod); got != want.Substrate {
		t.Errorf("desk go.mod: substrate %s; this checkout's go.mod requires %s", got, want.Substrate)
	}
	if !strings.Contains(gomod, "require github.com/hollis-labs/surface v"+want.Surface+"\n") {
		t.Errorf("desk go.mod does not require surface v%s:\n%s", want.Surface, gomod)
	}
}

// findManifests is Manifold's rule for finding apps (inventory.FindManifests in
// hollis-labs/manifold): a file named surface.yaml, outside node_modules, vendor, testdata and
// a scaffolding/presets tree. A repository with none is not an app to Manifold.
func findManifests(paths []string) []string {
	var out []string
	for _, p := range paths {
		if path.Base(p) != "surface.yaml" || strings.Contains("/"+p, "/scaffolding/presets/") {
			continue
		}
		skip := false
		for _, seg := range strings.Split(path.Dir(p), "/") {
			if seg == "node_modules" || seg == "vendor" || seg == "testdata" {
				skip = true
			}
		}
		if !skip {
			out = append(out, p)
		}
	}
	sort.Strings(out)
	return out
}

func TestFindManifestsRule(t *testing.T) {
	got := findManifests([]string{"surface.yaml", "cmd/a/surface.yaml", "cmd/a/substrate.yaml", "x/surface.yaml.tmpl",
		"node_modules/p/surface.yaml", "a/testdata/surface.yaml", "vendor/surface.yaml", "scaffolding/presets/d/files/surface.yaml"})
	if want := []string{"cmd/a/surface.yaml", "surface.yaml"}; !reflect.DeepEqual(got, want) {
		t.Fatalf("findManifests = %v, want %v", got, want)
	}
}

// The files `surface generate` writes for an app named app, relative to the repository.
func generatedFiles(app string) []string {
	return []string{
		"cmd/" + app + "/main.go",
		"cmd/" + app + "/substrate.yaml",
		"cmd/" + app + "/substrate_wiring.go",
		"cmd/" + app + "/surface_wiring.go",
		"cmd/" + app + "/webui/dist/.gitkeep",
		"cmd/" + app + "/webui/embed.go",
		"web/src/generated/" + app + ".ts",
	}
}

// TestSurfaceDesk_GeneratedLayout: a desk app renders in the layout every Surface app has,
// cmd/<app>/surface.yaml with the generated wiring beside it, so Manifold finds exactly one
// app; its Makefile and CI check the wiring and the registry copies; and git keeps the
// .gitkeep the embed needs while ignoring the build output and the machine's generated CSS.
func TestSurfaceDesk_GeneratedLayout(t *testing.T) {
	const app = "acme-desk"
	dir := renderSurface(t, "surface-desk", map[string]any{"repo_name": app, "github_owner": "example", "port": "8411"})

	for _, f := range append([]string{"cmd/" + app + "/surface.yaml", "modules/start/start.go", "modules/start/web/index.tsx",
		"src/main.tsx", "vite.config.ts", "Makefile", ".github/workflows/ci.yml", ".gitignore"}, generatedFiles(app)...) {
		if _, err := os.Stat(filepath.Join(dir, f)); err != nil {
			t.Errorf("missing %s", f)
		}
	}
	// The hand-wired layout is gone: no main, no webui and no views outside cmd/ and modules/.
	for _, f := range []string{"main.go", "webui", "src/modules", "web/vite.config.ts", "surface.yaml"} {
		if _, err := os.Stat(filepath.Join(dir, f)); !os.IsNotExist(err) {
			t.Errorf("%s should not be rendered (%v)", f, err)
		}
	}

	var m struct {
		App, Title, Addr string
		Modules          []string
	}
	if err := yaml.Unmarshal([]byte(readFile(t, filepath.Join(dir, "cmd", app, "surface.yaml"))), &m); err != nil {
		t.Fatal(err)
	}
	if m.App != app || m.Title != "Acme Desk" || m.Addr != "127.0.0.1:8411" || !reflect.DeepEqual(m.Modules, []string{"start"}) {
		t.Errorf("surface.yaml: %+v", m)
	}
	mainGo := readFile(t, filepath.Join(dir, "cmd", app, "main.go"))
	if !strings.Contains(mainGo, `"github.com/example/acme-desk/cmd/acme-desk/webui"`) {
		t.Errorf("main.go does not import the app's webui:\n%s", mainGo)
	}
	if w := readFile(t, filepath.Join(dir, "cmd", app, "surface_wiring.go")); !strings.Contains(w, `_ "github.com/example/acme-desk/modules/start"`) {
		t.Errorf("surface_wiring.go does not compile modules/start in:\n%s", w)
	}
	if w := readFile(t, filepath.Join(dir, "cmd", app, "substrate_wiring.go")); !strings.Contains(w, `\"addr\":\"127.0.0.1:8411\"`) {
		t.Errorf("substrate_wiring.go does not listen on the port:\n%s", w)
	}
	if !strings.Contains(readFile(t, filepath.Join(dir, "src/main.tsx")), `from "../web/src/generated/acme-desk"`) {
		t.Error("src/main.tsx does not mount the generated module list")
	}
	if !strings.Contains(readFile(t, filepath.Join(dir, "vite.config.ts")), `process.env.SURFACE_OUT ?? resolve(import.meta.dirname, "cmd/acme-desk/webui/dist")`) {
		t.Error("vite.config.ts does not build into cmd/acme-desk/webui/dist (or SURFACE_OUT)")
	}
	gomod := readFile(t, filepath.Join(dir, "go.mod"))
	for _, tool := range []string{"github.com/hollis-labs/surface/cmd/surface", "github.com/hollis-labs/substrate/cmd/substrate"} {
		if !regexp.MustCompile(`(?s)\ntool \([^)]*\t` + regexp.QuoteMeta(tool) + `\n`).MatchString(gomod) {
			t.Errorf("go.mod has no tool %s:\n%s", tool, gomod)
		}
	}

	makefile := readFile(t, filepath.Join(dir, "Makefile"))
	check := regexp.MustCompile(`(?m)^check:(.*)$`).FindStringSubmatch(makefile)
	if check == nil {
		t.Fatalf("Makefile has no check target:\n%s", makefile)
	}
	for _, target := range []string{"generate-check", "ui-verify", "lint", "typecheck", "build", "vet", "test", "go-build"} {
		if !strings.Contains(" "+check[1]+" ", " "+target+" ") {
			t.Errorf("make check does not run %s: %q", target, check[1])
		}
	}
	for _, want := range []string{"go tool surface generate -f $(SURFACE_YAML)", "SURFACE_YAML := cmd/acme-desk/surface.yaml",
		"git diff --exit-code -- $(GENERATED)", "go build -o bin/acme-desk ./cmd/acme-desk"} {
		if !strings.Contains(makefile, want) {
			t.Errorf("Makefile lacks %q", want)
		}
	}
	ci := readFile(t, filepath.Join(dir, ".github/workflows/ci.yml"))
	for _, want := range []string{"run: make generate-check", "run: npx surface-ui verify", "go build -o bin/acme-desk ./cmd/acme-desk"} {
		if !strings.Contains(ci, want) {
			t.Errorf("ci.yml lacks %q", want)
		}
	}

	if _, err := exec.LookPath("git"); err != nil {
		t.Skip("git not found: the .gitignore and Manifold checks need it")
	}
	gitIn(t, dir, "init", "-q")
	// What a build and a page build leave, beside what is rendered.
	for _, f := range []string{"cmd/acme-desk/webui/dist/index.html", "src/generated/surface-modules.css", "bin/acme-desk", "dist/x.tgz", ".data/surface.db"} {
		p := filepath.Join(dir, f)
		if err := os.MkdirAll(filepath.Dir(p), 0o755); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(p, []byte("x"), 0o644); err != nil {
			t.Fatal(err)
		}
	}
	gitIn(t, dir, "add", "-A")
	tracked := strings.Fields(gitIn(t, dir, "ls-files"))
	has := map[string]bool{}
	for _, f := range tracked {
		has[f] = true
	}
	for _, f := range generatedFiles(app) {
		if !has[f] {
			t.Errorf("git add -A does not keep %s", f)
		}
	}
	for _, f := range []string{"cmd/acme-desk/webui/dist/index.html", "src/generated/surface-modules.css", "bin/acme-desk", "dist/x.tgz", ".data/surface.db"} {
		if has[f] {
			t.Errorf("git add -A tracks %s, which .gitignore should leave out", f)
		}
	}
	if got := findManifests(tracked); !reflect.DeepEqual(got, []string{"cmd/acme-desk/surface.yaml"}) {
		t.Errorf("Manifold would find %v, want exactly cmd/acme-desk/surface.yaml", got)
	}
}

func gitIn(t *testing.T, dir string, args ...string) string {
	t.Helper()
	cmd := exec.Command("git", append([]string{"-c", "user.name=preset-test", "-c", "user.email=preset-test@example.com", "-c", "commit.gpgsign=false"}, args...)...)
	cmd.Dir = dir
	out, err := cmd.CombinedOutput()
	if err != nil {
		t.Fatalf("git %v: %v\n%s", args, err, out)
	}
	return string(out)
}

// needTools skips the test when a command it runs is not installed.
func needTools(t *testing.T, names ...string) {
	t.Helper()
	for _, n := range names {
		if _, err := exec.LookPath(n); err != nil {
			t.Skipf("%s not found: %v", n, err)
		}
	}
}

// needNetwork skips the test when a service it installs from cannot be reached.
func needNetwork(t *testing.T, urls ...string) {
	t.Helper()
	client := &http.Client{Timeout: 10 * time.Second}
	for _, u := range urls {
		resp, err := client.Head(u)
		if err != nil {
			t.Skipf("no network to %s: %v", u, err)
		}
		_ = resp.Body.Close()
	}
}

// deskAcceptance takes a fresh desk render the way a person does: commit it, `make setup`,
// commit, `make check`. The rendered wiring must be exactly what the released generator writes
// (setup regenerates it), and after check the tree is clean: the build's output is ignored and
// the .gitkeep the embed needs is kept. Manifold finds exactly one app in it.
func deskAcceptance(t *testing.T, dir, app string, must func(string, ...string), run func(string, ...string) (string, error)) {
	t.Helper()
	gitIn(t, dir, "init", "-q")
	gitIn(t, dir, "add", "-A")
	gitIn(t, dir, "commit", "-q", "-m", "render")
	must("make", "setup")
	generated := []string{"cmd/" + app, "web/src/generated"}
	if out, err := run("git", append([]string{"diff", "--exit-code", "--"}, generated...)...); err != nil {
		t.Errorf("the rendered wiring is not what `surface generate` writes:\n%s", out)
	}
	if out := gitIn(t, dir, append([]string{"ls-files", "--others", "--exclude-standard", "--"}, generated...)...); out != "" {
		t.Errorf("`surface generate` wrote files the preset does not render:\n%s", out)
	}
	gitIn(t, dir, "add", "-A")
	gitIn(t, dir, "commit", "-q", "-m", "setup")
	must("make", "check")
	if out := gitIn(t, dir, "status", "--porcelain"); out != "" {
		t.Errorf("make check left the tree changed:\n%s", out)
	}
	tracked := strings.Fields(gitIn(t, dir, "ls-files"))
	keep := "cmd/" + app + "/webui/dist/.gitkeep"
	found := false
	for _, f := range tracked {
		found = found || f == keep
	}
	if !found {
		t.Errorf("%s is not tracked after a build", keep)
	}
	if got := findManifests(tracked); !reflect.DeepEqual(got, []string{"cmd/" + app + "/surface.yaml"}) {
		t.Errorf("Manifold would find %v, want exactly cmd/%s/surface.yaml", got, app)
	}
}
